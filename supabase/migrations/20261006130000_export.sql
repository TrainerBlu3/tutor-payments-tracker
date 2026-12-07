-- CSV export of a comparison's new students. Logs the export in the same call and stamps
-- both snapshot hashes into the file, so a copy outside the database can be checked later.

-- Quotes a CSV field; a leading = + - @ is prefixed with ' so spreadsheets don't run it as a formula.
create function csv_field(v text) returns text language sql immutable as $$
  select '"' || replace(case when v ~ '^[=+\-@]' then '''' || v else coalesce(v, '') end, '"', '""') || '"'
$$;

-- Runs as the caller: RLS limits it to the caller's own comparisons.
create function export_new_students(p_comparison uuid) returns text language plpgsql as $$
declare
  c comparisons;
  a snapshots;
  b snapshots;
  v_rows text;
  v_count int;
begin
  select * into c from comparisons where id = p_comparison;
  if c.id is null then
    raise exception 'comparison not found';
  end if;
  select * into a from snapshots where id = c.snapshot_a;
  select * into b from snapshots where id = c.snapshot_b;

  select string_agg(concat_ws(',', csv_field(s.org_defined_id), s.user_id, csv_field(s.name), csv_field(s.email),
                              csv_field(case when s.is_active then 'active' else 'inactive' end)), E'\n'),
         count(*)
    into v_rows, v_count
    from new_students(p_comparison) s;

  insert into audit_log (action, target_id, detail)
  values ('csv_exported', p_comparison, jsonb_build_object(
    'rows', v_count, 'snapshot_a_hash', a.content_hash, 'snapshot_b_hash', b.content_hash));

  return concat_ws(E'\n',
    csv_field('Course') || ',' || csv_field(b.course_name) || ',' || b.org_unit_id,
    csv_field('Snapshot A') || ',' || csv_field(to_char(a.taken_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"')) || ',' || csv_field(a.content_hash),
    csv_field('Snapshot B') || ',' || csv_field(to_char(b.taken_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"')) || ',' || csv_field(b.content_hash),
    '',
    'Student ID,Brightspace ID,Name,Email,Account',
    v_rows) || E'\n';
end $$;

revoke execute on function export_new_students from public, anon;
grant execute on function export_new_students to authenticated;
