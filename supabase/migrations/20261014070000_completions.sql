-- Completion pay: instructors are also paid per learner who completes a course, meaning a Final Grade above 0
-- (W, SD, blanks and other non-numbers never count). No end date: a learner counts as soon as a grade above 0 appears.
-- Paid once per learner per course, separately from (and on top of) the enrolment payments.
-- Grades come only from the Multi-Class List layout that has a Final Grade column; only "completed" is stored, never the grade.

alter table pay_rates drop constraint pay_rates_kind_check;
alter table pay_rates add constraint pay_rates_kind_check check (kind in ('faculty', 'vocational', 'completion'));
insert into pay_rates (kind, amount) values ('completion', 76.30) on conflict (kind) do nothing;

alter table pay_runs drop constraint pay_runs_kind_check;
alter table pay_runs add constraint pay_runs_kind_check check (kind in ('base', 'new_learners', 'completion'));

alter table class_list_reports add column has_grades boolean not null default false;
alter table class_list_rows add column completed boolean not null default false;

-- Paid once per learner per course for enrolment, and once more for completion.
drop index paid_once;
create unique index paid_once on pay_run_lines (term, crn, student_id, (kind = 'completion'));

-- p_rows may carry "completed"; p_has_grades says whether the list had a Final Grade column at all.
drop function import_class_list(text, jsonb);
create function import_class_list(p_as_of text, p_rows jsonb, p_has_grades boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_as_of timestamptz := p_as_of::timestamp at time zone 'America/Vancouver';
  v_missing text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from class_list_reports where as_of = v_as_of) then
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

-- Enrolment preview: unchanged, except completion payments don't count as "already paid for".
drop function payment_preview(text);
create function payment_preview(p_term text) returns table (
  report_id uuid, as_of timestamptz, term text, crn text, subject text, number text, section text, title text,
  start_date date, payable_from date, payable boolean, instructor text, instructor_source text, kind text, rate numeric, enrolled int, students jsonb)
language sql stable as $$
  with r as (select r.* from class_list_reports r
              where exists (select 1 from class_list_rows l where l.report_id = r.id and l.term = p_term)
              order by r.as_of desc limit 1),
  c as (
    select l.term, l.crn, min(l.subject) as subject, min(l.number) as number, min(l.section) as section, min(l.title) as title,
           min(l.start_date) as start_date, count(*)::int as enrolled
      from r join class_list_rows l on l.report_id = r.id
     where l.term = p_term
     group by l.term, l.crn
  )
  select r.id, r.as_of, c.term, c.crn, c.subject, c.number, c.section, c.title, c.start_date, c.start_date + 18,
         c.start_date + 18 <= (r.as_of at time zone 'America/Vancouver')::date,
         coalesce(o.instructor, nullif(array_to_string(t.instructors, ' / '), ''), 'Unknown instructor'),
         case when o.instructor is not null then 'banner' when cardinality(t.instructors) > 0 then 'brightspace' end,
         coalesce(k.kind, 'faculty'), p.amount, c.enrolled,
         case when c.start_date + 18 <= (r.as_of at time zone 'America/Vancouver')::date then coalesce((
           select jsonb_agg(jsonb_build_object('student_id', l.student_id, 'name', concat_ws(' ', l.first_name, l.last_name)) order by l.last_name, l.first_name)
             from class_list_rows l
            where l.report_id = r.id and l.term = c.term and l.crn = c.crn
              and not exists (select 1 from pay_run_lines x where x.term = l.term and x.crn = l.crn and x.student_id = l.student_id
                                and x.kind <> 'completion')
         ), '[]'::jsonb) else '[]'::jsonb end
    from r cross join c
    left join course_offerings o on o.term = c.term and o.crn = c.crn
    left join lateral (select t.instructors from tracked_courses t
                        where t.name like '%-' || c.crn || '.' || c.term and cardinality(t.instructors) > 0 limit 1) t on true
    left join course_kinds k on k.subject = c.subject and k.number = c.number
    left join pay_rates p on p.kind = coalesce(k.kind, 'faculty')
   order by 12, c.subject, c.number, c.section
$$;


create function completion_preview(p_term text) returns table (
  report_id uuid, as_of timestamptz, term text, crn text, subject text, number text, section text, title text,
  start_date date, payable_from date, payable boolean, instructor text, instructor_source text, kind text, rate numeric, enrolled int, students jsonb)
language sql stable as $$
  with r as (select r.* from class_list_reports r
              where r.has_grades and exists (select 1 from class_list_rows l where l.report_id = r.id and l.term = p_term)
              order by r.as_of desc limit 1),
  c as (
    select l.term, l.crn, min(l.subject) as subject, min(l.number) as number, min(l.section) as section, min(l.title) as title,
           min(l.start_date) as start_date, count(*)::int as enrolled
      from r join class_list_rows l on l.report_id = r.id
     where l.term = p_term
     group by l.term, l.crn
  )
  select r.id, r.as_of, c.term, c.crn, c.subject, c.number, c.section, c.title, c.start_date, c.start_date + 18,
         true,
         coalesce(o.instructor, nullif(array_to_string(t.instructors, ' / '), ''), 'Unknown instructor'),
         case when o.instructor is not null then 'banner' when cardinality(t.instructors) > 0 then 'brightspace' end,
         'completion', p.amount, c.enrolled,
         coalesce((
           select jsonb_agg(jsonb_build_object('student_id', l.student_id, 'name', concat_ws(' ', l.first_name, l.last_name)) order by l.last_name, l.first_name)
             from class_list_rows l
            where l.report_id = r.id and l.term = c.term and l.crn = c.crn
              and l.completed
              and not exists (select 1 from pay_run_lines x where x.term = l.term and x.crn = l.crn and x.student_id = l.student_id
                                and x.kind = 'completion')
         ), '[]'::jsonb)
    from r cross join c
    left join course_offerings o on o.term = c.term and o.crn = c.crn
    left join lateral (select t.instructors from tracked_courses t
                        where t.name like '%-' || c.crn || '.' || c.term and cardinality(t.instructors) > 0 limit 1) t on true
    left join pay_rates p on p.kind = 'completion'
   order by 12, c.subject, c.number, c.section
$$;


create function finalize_completions(p_report_id uuid, p_term text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_run uuid;
  v_lines int;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from archived_terms where term = p_term) then
    raise exception 'term % is archived', p_term;
  end if;
  if p_report_id is distinct from (select report_id from completion_preview(p_term) limit 1) then
    raise exception 'a newer class list with grades was uploaded; review the completions again';
  end if;
  if exists (select 1 from completion_preview(p_term) where jsonb_array_length(students) > 0 and rate is null) then
    raise exception 'the completion rate is not set; enter it in Settings first';
  end if;

  insert into pay_runs (report_id, term, kind) values (p_report_id, p_term, 'completion') returning id into v_run;
  insert into pay_run_lines (run_id, term, crn, subject, number, section, title, start_date, instructor, student_id, name, kind, rate)
  select v_run, p.term, p.crn, p.subject, p.number, p.section, p.title, p.start_date, p.instructor, s->>'student_id', s->>'name', 'completion', p.rate
    from completion_preview(p_term) p cross join jsonb_array_elements(p.students) s;
  get diagnostics v_lines = row_count;
  if v_lines = 0 then
    raise exception 'no new completions to pay for';
  end if;
  insert into instructor_payments (run_id, instructor) select distinct v_run, instructor from pay_run_lines where run_id = v_run;
  insert into audit_log (action, target_id, detail)
  values ('completions_finalized', v_run, jsonb_build_object('report_id', p_report_id, 'term', p_term, 'students', v_lines,
    'total', (select sum(rate) from pay_run_lines where run_id = v_run)));
  return v_run;
end $$;

revoke execute on function import_class_list, payment_preview, completion_preview, finalize_completions from public, anon;
grant execute on function import_class_list, payment_preview, completion_preview, finalize_completions to authenticated;
