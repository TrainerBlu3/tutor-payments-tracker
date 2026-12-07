-- Courses are added and archived from the app. Archived courses keep their history but stop syncing.

alter table tracked_courses add column active boolean not null default true;

-- Same as before, plus: skip archived courses.
create or replace function next_course_to_sync() returns setof tracked_courses
language sql stable as $$
  select * from tracked_courses
   where active
     and (last_synced_at is null
          or (last_synced_at at time zone 'America/Vancouver')::date < (now() at time zone 'America/Vancouver')::date)
   order by last_synced_at nulls first
   limit 1
$$;

revoke execute on function next_course_to_sync from public, anon, authenticated;
grant execute on function next_course_to_sync to service_role;

-- p_courses: [{"org_unit_id": 15296, "name": "COSC 111"}, ...]; already-tracked ones are skipped.
-- Returns how many were added; each one is logged.
create function track_courses(p_courses jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_added int;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  with added as (
    insert into tracked_courses (org_unit_id, name)
    select c.org_unit_id, coalesce(nullif(trim(c.name), ''), 'Course ' || c.org_unit_id)
      from jsonb_to_recordset(p_courses) as c(org_unit_id bigint, name text)
    on conflict (org_unit_id) do nothing
    returning org_unit_id, name)
  insert into audit_log (action, detail)
  select 'course_added', jsonb_build_object('org_unit_id', org_unit_id, 'name', name) from added;
  get diagnostics v_added = row_count;
  return v_added;
end $$;

create function set_course_active(p_org_unit_id bigint, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  update tracked_courses set active = p_active where org_unit_id = p_org_unit_id;
  if not found then
    raise exception 'course is not tracked';
  end if;
  insert into audit_log (action, detail)
  values (case when p_active then 'course_restored' else 'course_archived' end,
          jsonb_build_object('org_unit_id', p_org_unit_id));
end $$;

revoke execute on function track_courses, set_course_active from public, anon;
grant execute on function track_courses, set_course_active to authenticated;
