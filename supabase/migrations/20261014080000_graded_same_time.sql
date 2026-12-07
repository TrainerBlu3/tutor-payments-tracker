-- The same Banner report can come in two layouts with the same "Data as of": with grades and without ("Tutor payments").
-- Each may now be uploaded once, so the graded one can still be added for completions after the other was uploaded.

alter table class_list_reports drop constraint class_list_reports_as_of_key;
alter table class_list_reports add constraint class_list_reports_as_of_key unique (as_of, has_grades);

create or replace function import_class_list(p_as_of text, p_rows jsonb, p_has_grades boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_as_of timestamptz := p_as_of::timestamp at time zone 'America/Vancouver';
  v_missing text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from class_list_reports where as_of = v_as_of and has_grades = p_has_grades) then
    raise exception 'this class list (data as of %) was already uploaded', p_as_of;
  end if;

  create temp table incoming on commit drop as
  select r.term, r.crn, r.subject, r.number, r.title, r.section, r.student_id, r.first_name, r.last_name, r.email,
         coalesce(r.start_date, o.start_date) as start_date, coalesce(r.end_date, o.end_date) as end_date,
         coalesce(r.vocational, false) as vocational, coalesce(r.completed, false) as completed
    from jsonb_to_recordset(p_rows) as r(term text, crn text, subject text, number text, title text, section text, student_id text,
                                         first_name text, last_name text, email text, start_date date, end_date date,
                                         vocational boolean, completed boolean)
    left join course_offerings o on o.term = r.term and o.crn = r.crn;

  select string_agg(distinct subject || ' ' || number || ' ' || section || ' (term ' || term || ')', ', ') into v_missing
    from incoming where start_date is null;
  if v_missing is not null then
    raise exception 'no start date for %: upload the Course offerings report for that term first', v_missing;
  end if;

  insert into class_list_reports (as_of, enrolments, has_grades) values (v_as_of, jsonb_array_length(p_rows), p_has_grades) returning id into v_id;
  insert into class_list_rows (report_id, term, crn, subject, number, title, section, student_id, first_name, last_name, email, start_date, end_date, completed)
  select distinct on (term, crn, student_id)
         v_id, term, crn, subject, number, title, section, student_id, first_name, last_name, email, start_date, end_date, completed
    from incoming;
  insert into course_kinds (subject, number, kind)
  select distinct subject, number, 'vocational' from incoming where vocational
  on conflict (subject, number) do nothing;

  insert into audit_log (action, target_id, detail)
  values ('class_list_imported', v_id, jsonb_build_object('as_of', v_as_of, 'rows', jsonb_array_length(p_rows), 'has_grades', p_has_grades));
  return v_id;
end $$;
