-- Course view (scan history) and renaming courses.

-- A course's Brightspace scans, newest first, with learners added/dropped vs the scan before and
-- how often each was verified unchanged. Runs as the caller, so RLS applies.
create function scan_history(p_org_unit_id bigint)
returns table (snapshot_id uuid, taken_at timestamptz, learners int, added int, dropped int, checks int, last_checked timestamptz)
language sql stable as $$
  with s as (
    select id, taken_at, lag(id) over (order by taken_at) as prev_id
      from snapshots
     where org_unit_id = p_org_unit_id and source = 'brightspace'
  )
  select s.id,
         s.taken_at,
         (select count(*)::int from snapshot_members m where m.snapshot_id = s.id),
         (select count(*)::int from snapshot_members m
           where m.snapshot_id = s.id and s.prev_id is not null
             and not exists (select 1 from snapshot_members p where p.snapshot_id = s.prev_id and p.user_id = m.user_id)),
         (select count(*)::int from snapshot_members p
           where p.snapshot_id = s.prev_id
             and not exists (select 1 from snapshot_members m where m.snapshot_id = s.id and m.user_id = p.user_id)),
         (select count(*)::int from snapshot_checks c where c.snapshot_id = s.id),
         (select max(c.checked_at) from snapshot_checks c where c.snapshot_id = s.id)
    from s
   order by s.taken_at desc
$$;

revoke execute on function scan_history from public, anon;
grant execute on function scan_history to authenticated;

-- Optional name shown in the app instead of the Brightspace name; sync only ever updates "name".
alter table tracked_courses add column display_name text;

-- An empty name clears it, falling back to the Brightspace name. Logged.
create function rename_course(p_org_unit_id bigint, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  update tracked_courses set display_name = nullif(trim(p_name), '') where org_unit_id = p_org_unit_id;
  if not found then
    raise exception 'course is not tracked';
  end if;
  insert into audit_log (action, detail)
  values ('course_renamed', jsonb_build_object('org_unit_id', p_org_unit_id, 'display_name', nullif(trim(p_name), '')));
end $$;

revoke execute on function rename_course from public, anon;
grant execute on function rename_course to authenticated;
