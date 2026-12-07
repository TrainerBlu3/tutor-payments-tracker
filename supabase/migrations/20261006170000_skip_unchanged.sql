-- Unchanged rosters are no longer saved again. Every sync records a check instead, pointing at the
-- snapshot that still matches, so each checked day stays pickable and "verified unchanged at T" is on record.

create table snapshot_checks (
  id bigint generated always as identity primary key,
  snapshot_id uuid not null references snapshots,
  checked_at timestamptz not null default now()
);
create index on snapshot_checks (snapshot_id);

-- Existing snapshots count as checked when they were taken.
insert into snapshot_checks (snapshot_id, checked_at) select id, taken_at from snapshots;

create trigger append_only before update or delete on snapshot_checks for each row execute function forbid_change();
alter table snapshot_checks enable row level security;
create policy "visible snapshot" on snapshot_checks for select to authenticated
  using (exists (select 1 from snapshots s where s.id = snapshot_id));
grant select on snapshot_checks to authenticated, service_role;

-- Now returns whether a new snapshot was saved (changed) or the latest one still matches.
drop function create_snapshot(bigint, text, text, jsonb);

create function create_snapshot(p_org_unit_id bigint, p_course_name text, p_source text, p_members jsonb)
returns table (snapshot_id uuid, changed boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_owner uuid := case when p_source = 'brightspace' then null else auth.uid() end;
  v_id uuid;
  v_hash text;
  v_prev_hash text;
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

  -- Same roster as this course's latest Brightspace snapshot: record the check, save nothing new.
  if p_source = 'brightspace' then
    select s.id, s.content_hash into v_id, v_prev_hash
      from snapshots s
     where s.org_unit_id = p_org_unit_id and s.source = 'brightspace'
     order by s.taken_at desc
     limit 1;
    if v_prev_hash = v_hash then
      insert into snapshot_checks (snapshot_id) values (v_id);
      return query select v_id, false;
      return;
    end if;
  end if;

  insert into snapshots (owner, org_unit_id, course_name, source, content_hash)
  values (v_owner, p_org_unit_id, p_course_name, p_source, v_hash)
  returning id into v_id;

  insert into snapshot_members (snapshot_id, user_id, org_defined_id, name, email, role, is_active)
  select v_id, m.user_id, m.org_defined_id, m.name, m.email, m.role, coalesce(m.is_active, true)
    from jsonb_to_recordset(p_members) as m(user_id bigint, org_defined_id text, name text, email text, role text, is_active boolean);

  insert into snapshot_checks (snapshot_id) values (v_id);

  insert into audit_log (actor, action, target_id, detail)
  values (v_owner, 'snapshot_created', v_id, jsonb_build_object(
    'org_unit_id', p_org_unit_id, 'source', p_source,
    'members', jsonb_array_length(p_members), 'content_hash', v_hash));

  return query select v_id, true;
end $$;

revoke execute on function create_snapshot from public, anon;
grant execute on function create_snapshot to authenticated, service_role;
