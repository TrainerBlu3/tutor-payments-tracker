-- Brightspace username is the student ID people use (Org Defined Id is a different number).
-- Adding it to the hash means each course's next sync saves one "details only" scan.

alter table snapshot_members add column username text;

create or replace function create_snapshot(p_org_unit_id bigint, p_course_name text, p_source text, p_members jsonb)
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
           concat_ws('|', m.user_id, m.username, m.org_defined_id, m.name, m.email, m.role, coalesce(m.is_active, true)), E'\n' order by m.user_id), ''), 'UTF8')), 'hex')
    into v_hash
    from jsonb_to_recordset(p_members) as m(user_id bigint, username text, org_defined_id text, name text, email text, role text, is_active boolean);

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

  insert into snapshot_members (snapshot_id, user_id, username, org_defined_id, name, email, role, is_active)
  select v_id, m.user_id, m.username, m.org_defined_id, m.name, m.email, m.role, coalesce(m.is_active, true)
    from jsonb_to_recordset(p_members) as m(user_id bigint, username text, org_defined_id text, name text, email text, role text, is_active boolean);

  insert into snapshot_checks (snapshot_id) values (v_id);

  insert into audit_log (actor, action, target_id, detail)
  values (v_owner, 'snapshot_created', v_id, jsonb_build_object(
    'org_unit_id', p_org_unit_id, 'source', p_source,
    'members', jsonb_array_length(p_members), 'content_hash', v_hash));

  return query select v_id, true;
end $$;

-- "Student ID" in the CSV is now the username.
create or replace function csv_member(m snapshot_members, added text) returns text language sql immutable as $$
  select concat_ws(',', csv_field(m.username), m.user_id, csv_field(m.name), csv_field(m.email),
                   csv_field(case when m.is_active then 'active' else 'inactive' end), csv_field(added))
$$;
