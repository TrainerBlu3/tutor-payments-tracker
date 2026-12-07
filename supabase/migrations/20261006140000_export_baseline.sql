-- Export now lists everyone enrolled at A, then the students new by B, with totals.

create function csv_member(m snapshot_members, added text) returns text language sql immutable as $$
  select concat_ws(',', csv_field(m.org_defined_id), m.user_id, csv_field(m.name), csv_field(m.email),
                   csv_field(case when m.is_active then 'active' else 'inactive' end), csv_field(added))
$$;

create or replace function export_new_students(p_comparison uuid) returns text language plpgsql as $$
declare
  c comparisons;
  a snapshots;
  b snapshots;
  v_rows text;
  n_a int;
  n_new int;
  n_b int;
begin
  select * into c from comparisons where id = p_comparison;
  if c.id is null then
    raise exception 'comparison not found';
  end if;
  select * into a from snapshots where id = c.snapshot_a;
  select * into b from snapshots where id = c.snapshot_b;

  select count(*) into n_a from snapshot_members where snapshot_id = a.id;
  select count(*) into n_b from snapshot_members where snapshot_id = b.id;
  select count(*) into n_new from new_students(p_comparison);

  select string_agg(line, E'\n' order by grp, ord) into v_rows
    from (select 1 as grp, row_number() over (order by m.name, m.user_id) as ord, csv_member(m, 'Snapshot A') as line
            from snapshot_members m where m.snapshot_id = a.id
          union all
          select 2, row_number() over (order by s.is_active desc, s.name, s.user_id), csv_member(s, 'New by B')
            from new_students(p_comparison) s) t;

  insert into audit_log (action, target_id, detail)
  values ('csv_exported', p_comparison, jsonb_build_object(
    'enrolled_at_a', n_a, 'new', n_new, 'enrolled_at_b', n_b,
    'snapshot_a_hash', a.content_hash, 'snapshot_b_hash', b.content_hash));

  return concat_ws(E'\n',
    csv_field('Course') || ',' || csv_field(b.course_name) || ',' || b.org_unit_id,
    csv_field('Snapshot A') || ',' || csv_field(to_char(a.taken_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"')) || ',' || csv_field(a.content_hash),
    csv_field('Snapshot B') || ',' || csv_field(to_char(b.taken_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"')) || ',' || csv_field(b.content_hash),
    csv_field('Enrolled at A') || ',' || n_a,
    csv_field('New by B') || ',' || n_new,
    csv_field('Total (A + new)') || ',' || (n_a + n_new),
    csv_field('Enrolled at B') || ',' || n_b,
    '',
    'Student ID,Brightspace ID,Name,Email,Account,Added',
    v_rows) || E'\n';
end $$;
