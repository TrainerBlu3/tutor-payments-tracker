-- CSV of one scan's class list (the course view's "Export CSV"). Logged like comparison exports.
-- Runs as the caller, so RLS limits it to scans the caller can see.
create or replace function export_roster(p_snapshot_id uuid) returns text language plpgsql as $$
declare
  s snapshots;
  v_rows text;
  v_count int;
begin
  select * into s from snapshots where id = p_snapshot_id;
  if s.id is null then
    raise exception 'scan not found';
  end if;

  select string_agg(concat_ws(',', csv_field(m.org_defined_id), m.user_id, csv_field(m.name), csv_field(m.email),
                              csv_field(case when m.is_active then 'active' else 'inactive' end)),
                    E'\n' order by m.name, m.user_id),
         count(*)
    into v_rows, v_count
    from snapshot_members m
   where m.snapshot_id = s.id;

  insert into audit_log (action, target_id, detail)
  values ('csv_exported', s.id, jsonb_build_object('kind', 'class_list', 'rows', v_count, 'content_hash', s.content_hash));

  return concat_ws(E'\n',
    csv_field('Course') || ',' || csv_field(s.course_name) || ',' || s.org_unit_id,
    csv_field('Scan') || ',' || csv_field(to_char(s.taken_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"')) || ',' || csv_field(s.content_hash),
    csv_field('Learners') || ',' || v_count,
    '',
    'Student ID,Brightspace ID,Name,Email,Account',
    v_rows) || E'\n';
end $$;

revoke execute on function export_roster from public, anon;
grant execute on function export_roster to authenticated;
