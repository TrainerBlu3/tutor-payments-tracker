-- Enrollment snapshots, comparisons and an append-only audit trail.
-- "New students" = in snapshot B, not in snapshot A (same course, A older than B).

create table tracked_courses (
  org_unit_id bigint primary key,
  name text not null,
  last_synced_at timestamptz,
  last_error text
);

create table snapshots (
  id uuid primary key default gen_random_uuid(),
  owner uuid references auth.users,               -- null = pulled from Brightspace by the server
  org_unit_id bigint not null,
  course_name text,
  source text not null check (source in ('brightspace', 'csv')),
  taken_at timestamptz not null default now(),
  content_hash text not null,                     -- sha256 of the sorted member rows
  check ((source = 'brightspace') = (owner is null))
);

-- Only learners are stored (filtered at pull), so comparisons need no role filter.
create table snapshot_members (
  snapshot_id uuid not null references snapshots on delete restrict,
  user_id bigint not null,                        -- Brightspace UserId, the match key
  org_defined_id text,
  name text,
  email text,
  role text,
  is_active boolean not null default true,        -- Brightspace account status at snapshot time
  primary key (snapshot_id, user_id)
);

create table comparisons (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users,
  snapshot_a uuid not null references snapshots,
  snapshot_b uuid not null references snapshots,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  actor uuid default auth.uid(),                  -- null = server job
  action text not null,
  target_id uuid,
  detail jsonb,
  at timestamptz not null default now()
);

-- Append-only: nobody edits or deletes history, service role included.
create function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name;
end $$;

create trigger append_only before update or delete on snapshots for each row execute function forbid_change();
create trigger append_only before update or delete on snapshot_members for each row execute function forbid_change();
create trigger append_only before update or delete on comparisons for each row execute function forbid_change();
create trigger append_only before update or delete on audit_log for each row execute function forbid_change();
-- Explicit grants (project has "automatically expose new tables" off). anon gets nothing.
grant select on tracked_courses, snapshots, snapshot_members, comparisons, audit_log to authenticated, service_role;
grant insert on comparisons, audit_log to authenticated;
grant insert, update on tracked_courses to service_role;

-- Row level security. Snapshots are written only through create_snapshot().
alter table tracked_courses enable row level security;
alter table snapshots enable row level security;
alter table snapshot_members enable row level security;
alter table comparisons enable row level security;
alter table audit_log enable row level security;

create policy "signed in can read" on tracked_courses for select to authenticated using (true);
create policy "shared or own" on snapshots for select to authenticated using (owner is null or owner = auth.uid());
create policy "visible snapshot" on snapshot_members for select to authenticated
  using (exists (select 1 from snapshots s where s.id = snapshot_id));
create policy "read own" on comparisons for select to authenticated using (owner = auth.uid());
create policy "create own" on comparisons for insert to authenticated with check (owner = auth.uid());
create policy "read own" on audit_log for select to authenticated using (actor = auth.uid());
create policy "log own export" on audit_log for insert to authenticated
  with check (actor = auth.uid() and action = 'csv_exported');

-- Saves a snapshot and its members in one transaction, hashes them, logs it.
-- p_members: [{"user_id": 123, "org_defined_id": "...", "name": "...", "email": "...", "role": "Learner", "is_active": true}, ...]
create function create_snapshot(p_org_unit_id bigint, p_course_name text, p_source text, p_members jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid := case when p_source = 'brightspace' then null else auth.uid() end;
  v_id uuid;
  v_hash text;
begin
  if p_source = 'brightspace' and auth.role() is distinct from 'service_role' then
    raise exception 'only the server can save Brightspace snapshots';
  end if;
  if p_source <> 'brightspace' and v_owner is null then
    raise exception 'not signed in';
  end if;

  select encode(sha256(convert_to(coalesce(string_agg(
           concat_ws('|', m.user_id, m.org_defined_id, m.name, m.email, m.role, coalesce(m.is_active, true)), E'\n' order by m.user_id), ''), 'UTF8')), 'hex')
    into v_hash
    from jsonb_to_recordset(p_members) as m(user_id bigint, org_defined_id text, name text, email text, role text, is_active boolean);

  insert into snapshots (owner, org_unit_id, course_name, source, content_hash)
  values (v_owner, p_org_unit_id, p_course_name, p_source, v_hash)
  returning id into v_id;

  insert into snapshot_members (snapshot_id, user_id, org_defined_id, name, email, role, is_active)
  select v_id, m.user_id, m.org_defined_id, m.name, m.email, m.role, coalesce(m.is_active, true)
    from jsonb_to_recordset(p_members) as m(user_id bigint, org_defined_id text, name text, email text, role text, is_active boolean);

  insert into audit_log (actor, action, target_id, detail)
  values (v_owner, 'snapshot_created', v_id, jsonb_build_object(
    'org_unit_id', p_org_unit_id, 'source', p_source,
    'members', jsonb_array_length(p_members), 'content_hash', v_hash));

  return v_id;
end $$;

revoke execute on function create_snapshot from public, anon;
grant execute on function create_snapshot to authenticated, service_role;

-- Runs as the caller, so RLS hides snapshots the user can't see.
create function check_comparison() returns trigger language plpgsql as $$
declare
  a snapshots;
  b snapshots;
begin
  select * into a from snapshots where id = new.snapshot_a;
  select * into b from snapshots where id = new.snapshot_b;
  if a.id is null or b.id is null then
    raise exception 'snapshot not found';
  end if;
  if a.org_unit_id <> b.org_unit_id then
    raise exception 'snapshots are from different courses';
  end if;
  if a.taken_at >= b.taken_at then
    raise exception 'snapshot A must be older than snapshot B';
  end if;
  return new;
end $$;

create trigger check_comparison before insert on comparisons for each row execute function check_comparison();

create function log_comparison() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (actor, action, target_id, detail)
  values (new.owner, 'comparison_created', new.id,
          jsonb_build_object('snapshot_a', new.snapshot_a, 'snapshot_b', new.snapshot_b));
  return new;
end $$;

create trigger log_comparison after insert on comparisons for each row execute function log_comparison();

-- The comparison itself: students in B who were not in A (active or inactive in A).
-- Active ones first; the app shows inactive new students as a separate list.
create function new_students(p_comparison uuid) returns setof snapshot_members
language sql stable as $$
  select b.*
    from comparisons c
    join snapshot_members b on b.snapshot_id = c.snapshot_b
   where c.id = p_comparison
     and not exists (select 1 from snapshot_members a
                      where a.snapshot_id = c.snapshot_a and a.user_id = b.user_id)
   order by b.is_active desc, b.name;
$$;
