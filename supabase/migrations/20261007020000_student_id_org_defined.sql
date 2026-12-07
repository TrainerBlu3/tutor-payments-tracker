-- Back to Org Defined Id as "Student ID" in the CSV (username stays stored, unused for now).
create or replace function csv_member(m snapshot_members, added text) returns text language sql immutable as $$
  select concat_ws(',', csv_field(m.org_defined_id), m.user_id, csv_field(m.name), csv_field(m.email),
                   csv_field(case when m.is_active then 'active' else 'inactive' end), csv_field(added))
$$;
