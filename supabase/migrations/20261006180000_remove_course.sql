-- Remove a course added by mistake. Only allowed while it has no snapshots: history is never deleted.
create function remove_course(p_org_unit_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from snapshots where org_unit_id = p_org_unit_id) then
    raise exception 'course has snapshots; archive it instead';
  end if;
  delete from tracked_courses where org_unit_id = p_org_unit_id;
  if not found then
    raise exception 'course is not tracked';
  end if;
  insert into audit_log (action, detail) values ('course_removed', jsonb_build_object('org_unit_id', p_org_unit_id));
end $$;

revoke execute on function remove_course from public, anon;
grant execute on function remove_course to authenticated;
