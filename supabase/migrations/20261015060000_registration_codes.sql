-- Registration codes (from Banner): only registered students are paid for. AU (audit), IR (web registered),
-- PR (registered, prerequisite pending) and RE (registered) count; WL (waitlist) and every dropped code don't.
-- NP = "Removed for Non-payment", a drop. Rows left out are counted on the upload.

alter table class_list_reports add column not_registered int not null default 0;

create or replace function import_class_list(p_as_of text, p_rows jsonb, p_has_grades boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_as_of timestamptz := p_as_of::timestamp at time zone 'America/Vancouver';
  v_missing text;
  v_skipped int;
  v_not_registered int;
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
         coalesce(r.vocational, false) as vocational, coalesce(r.completed, false) as completed, upper(nullif(trim(r.registration_code), '')) as registration_code
    from jsonb_to_recordset(p_rows) as r(term text, crn text, subject text, number text, title text, section text, student_id text,
                                         first_name text, last_name text, email text, start_date date, end_date date,
                                         vocational boolean, completed boolean, registration_code text)
    left join course_offerings o on o.term = r.term and o.crn = r.crn;

  -- Safety check: when a term's Course offerings are uploaded, rows for courses not in them (other campuses, rows left
  -- hidden by an Excel filter) are skipped, so they can never end up in a payment.
  delete from incoming i
   where exists (select 1 from course_offerings o where o.term = i.term)
     and not exists (select 1 from course_offerings o where o.term = i.term and o.crn = i.crn);
  get diagnostics v_skipped = row_count;

  -- Only registered students are paid for: AU audit, IR web registered, PR registered (prereq pending), RE registered.
  -- Waitlisted (WL) and dropped/withdrawn rows (AW, CD, CW, DD, IW, IX, MW, ND, NP, PD, RC, RW, TA, TP, ...) are left out,
  -- so they count as not enrolled. Lists without a Registration Code column are taken as all registered.
  delete from incoming where registration_code is not null and registration_code not in ('AU', 'IR', 'PR', 'RE');
  get diagnostics v_not_registered = row_count;
  if not exists (select 1 from incoming) then
    raise exception 'none of the % rows match a course in the Course offerings report for that term', jsonb_array_length(p_rows);
  end if;

  select string_agg(distinct subject || ' ' || number || ' ' || section || ' (term ' || term || ')', ', ') into v_missing
    from incoming where start_date is null;
  if v_missing is not null then
    raise exception 'no start date for %: upload the Course offerings report for that term first', v_missing;
  end if;

  insert into class_list_reports (as_of, enrolments, has_grades, skipped, not_registered) values (v_as_of, (select count(*) from incoming), p_has_grades, v_skipped, v_not_registered) returning id into v_id;
  insert into class_list_rows (report_id, term, crn, subject, number, title, section, student_id, first_name, last_name, email, start_date, end_date, completed)
  select distinct on (term, crn, student_id)
         v_id, term, crn, subject, number, title, section, student_id, first_name, last_name, email, start_date, end_date, completed
    from incoming;
  insert into course_kinds (subject, number, kind)
  select distinct subject, number, 'vocational' from incoming where vocational
  on conflict (subject, number) do nothing;

  insert into audit_log (action, target_id, detail)
  values ('class_list_imported', v_id, jsonb_build_object('as_of', v_as_of, 'rows', jsonb_array_length(p_rows), 'skipped', v_skipped, 'not_registered', v_not_registered, 'has_grades', p_has_grades));
  return v_id;
end $$;
