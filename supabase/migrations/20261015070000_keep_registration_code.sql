-- Keep each learner's registration code (AU/IR/PR/RE). After the late-registration period only staff can register
-- students (RE), so late registrations are always RE: the base list's late-registration picks are limited to RE learners.

alter table class_list_rows add column registration_code text;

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
  insert into class_list_rows (report_id, term, crn, subject, number, title, section, student_id, first_name, last_name, email, start_date, end_date, completed, registration_code)
  select distinct on (term, crn, student_id)
         v_id, term, crn, subject, number, title, section, student_id, first_name, last_name, email, start_date, end_date, completed, registration_code
    from incoming;
  insert into course_kinds (subject, number, kind)
  select distinct subject, number, 'vocational' from incoming where vocational
  on conflict (subject, number) do nothing;

  insert into audit_log (action, target_id, detail)
  values ('class_list_imported', v_id, jsonb_build_object('as_of', v_as_of, 'rows', jsonb_array_length(p_rows), 'skipped', v_skipped, 'not_registered', v_not_registered, 'has_grades', p_has_grades));
  return v_id;
end $$;


create or replace function payment_preview(p_term text) returns table (
  report_id uuid, as_of timestamptz, term text, crn text, subject text, number text, section text, title text,
  start_date date, payable_from date, payable boolean, instructor text, instructor_source text, tutor_id text, intake text, kind text, rate numeric, enrolled int, students jsonb)
language sql stable as $$
  with r as (select r.* from class_list_reports r
              where exists (select 1 from class_list_rows l where l.report_id = r.id and l.term = p_term)
              order by r.as_of desc, r.has_grades desc limit 1),
  c as (
    select l.term, l.crn, min(l.subject) as subject, min(l.number) as number, min(l.section) as section, min(l.title) as title,
           min(l.start_date) as start_date, count(*)::int as enrolled
      from r join class_list_rows l on l.report_id = r.id
     where l.term = p_term
     group by l.term, l.crn
  )
  select r.id, r.as_of, c.term, c.crn, c.subject, c.number, c.section, c.title, c.start_date, baseline_for(c.term, c.start_date),
         baseline_for(c.term, c.start_date) <= (r.as_of at time zone 'America/Vancouver')::date,
         ci.instructor, ci.source, ci.tutor_id, ci.intake,
         coalesce(k.kind, 'faculty'), p.amount, c.enrolled,
         case when baseline_for(c.term, c.start_date) <= (r.as_of at time zone 'America/Vancouver')::date then coalesce((
           select jsonb_agg(jsonb_build_object('student_id', l.student_id, 'name', concat_ws(' ', l.first_name, l.last_name), 'code', l.registration_code) order by l.last_name, l.first_name)
             from class_list_rows l
            where l.report_id = r.id and l.term = c.term and l.crn = c.crn
              and not exists (select 1 from pay_run_lines x where x.term = l.term and x.crn = l.crn and x.student_id = l.student_id
                                and x.kind <> 'completion')
         ), '[]'::jsonb) else '[]'::jsonb end
    from r cross join c
    cross join lateral course_instructor(c.term, c.crn) ci
    left join course_kinds k on k.subject = c.subject and k.number = c.number
    left join pay_rates p on p.kind = coalesce(k.kind, 'faculty')
   order by 12, c.subject, c.number, c.section
$$;

