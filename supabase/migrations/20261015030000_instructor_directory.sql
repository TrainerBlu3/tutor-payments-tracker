-- Instructor directory and two payroll memos.
-- course_instructors: per term and CRN, the payroll name ("WILLOW, TIMOTHY"), tutor ID, intake (S/SJ/SM/SJM = the
--   intakes a course runs in: September, January, May) and, for the transition term, the count already paid. Loaded
--   from the payroll memo (paste) or edited in the app. It wins over the Course offerings report and Brightspace.
-- Rates: vocational registration $91.99 and vocational completion $71.99 (PNUR 113 only); faculty completion stays $76.30.
-- finalize_payment can set aside learners as late registrations when setting the base list (they stay unpaid).

create table course_instructors (
  term text not null,
  crn text not null,
  instructor text not null,
  tutor_id text,
  intake text,
  paid_count int,           -- already paid outside the app (transition term), from the payroll memo
  set_at timestamptz not null default now(),
  set_by uuid default auth.uid() references auth.users,
  primary key (term, crn)
);
alter table course_instructors enable row level security;
create policy "signed in can read" on course_instructors for select to authenticated using (true);
grant select on course_instructors to authenticated, service_role;

-- Who teaches a course in a term: the directory, else the Course offerings report, else Brightspace's instructors.
create function course_instructor(p_term text, p_crn text) returns table (instructor text, source text, tutor_id text, intake text)
language sql stable as $$
  select coalesce(d.instructor, o.instructor, nullif(array_to_string(t.instructors, ' / '), ''), 'Unknown instructor'),
         case when d.instructor is not null then 'directory' when o.instructor is not null then 'banner'
              when cardinality(t.instructors) > 0 then 'brightspace' end,
         d.tutor_id, d.intake
    from (select 1) one
    left join course_instructors d on d.term = p_term and d.crn = p_crn
    left join course_offerings o on o.term = p_term and o.crn = p_crn
    left join lateral (select t.instructors from tracked_courses t
                        where t.name like '%-' || p_crn || '.' || p_term and cardinality(t.instructors) > 0 limit 1) t on true
$$;

-- p_rows: [{"instructor", "tutor_id", "subject", "number", "section" (optional), "intake", "count"}, ...] from the memo.
-- Each line is matched to a CRN in the term's uploads or offerings by subject + number (+ section). Returns what didn't match.
create function import_payroll_memo(p_term text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_saved int;
  v_unmatched jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  create temp table memo on commit drop as
  select r.*, (select array_agg(distinct x.crn) from (
            select crn, subject, number, section from class_list_rows where term = p_term
            union select crn, subject, split_part(course, ' - ', 1), section from course_offerings where term = p_term) x
          where x.subject = upper(r.subject) and x.number = upper(r.number)
            and (coalesce(r.section, '') = '' or x.section = upper(r.section))) as crns
    from jsonb_to_recordset(p_rows) as r(instructor text, tutor_id text, subject text, number text, section text, intake text, count int);
  insert into course_instructors (term, crn, instructor, tutor_id, intake, paid_count)
  select p_term, crns[1], instructor, nullif(tutor_id, ''), nullif(intake, ''), count from memo where cardinality(crns) = 1
  on conflict (term, crn) do update set instructor = excluded.instructor, tutor_id = excluded.tutor_id, intake = excluded.intake,
    paid_count = excluded.paid_count, set_at = now(), set_by = auth.uid();
  get diagnostics v_saved = row_count;
  select coalesce(jsonb_agg(subject || ' ' || number || coalesce(' ' || nullif(section, ''), '')
           || case when crns is null then ' (no such course this term)' else ' (several sections: add D11/D12)' end), '[]')
    into v_unmatched from memo where coalesce(cardinality(crns), 0) <> 1;
  insert into audit_log (action, detail) values ('payroll_memo_imported', jsonb_build_object('term', p_term, 'saved', v_saved, 'unmatched', v_unmatched));
  return jsonb_build_object('saved', v_saved, 'unmatched', v_unmatched);
end $$;

create function set_course_instructor(p_term text, p_crn text, p_instructor text, p_tutor_id text, p_intake text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if coalesce(trim(p_instructor), '') = '' then
    delete from course_instructors where term = p_term and crn = p_crn;
  else
    insert into course_instructors (term, crn, instructor, tutor_id, intake) values (p_term, p_crn, trim(p_instructor), nullif(trim(p_tutor_id), ''), nullif(trim(p_intake), ''))
    on conflict (term, crn) do update set instructor = excluded.instructor, tutor_id = excluded.tutor_id, intake = excluded.intake, set_at = now(), set_by = auth.uid();
  end if;
  insert into audit_log (action, detail) values ('course_instructor_set', jsonb_build_object('term', p_term, 'crn', p_crn, 'instructor', p_instructor));
end $$;

alter table pay_rates drop constraint pay_rates_kind_check;
alter table pay_rates add constraint pay_rates_kind_check check (kind in ('faculty', 'vocational', 'completion', 'completion_vocational'));
insert into pay_rates (kind, amount) values ('completion_vocational', 71.99) on conflict (kind) do nothing;
update pay_rates set amount = 91.99, updated_at = now() where kind = 'vocational' and amount is null;

drop function finalize_payment(uuid, text);
drop function payment_preview(text);
drop function completion_preview(text);
drop function pay_run_summary(uuid);

create function payment_preview(p_term text) returns table (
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
           select jsonb_agg(jsonb_build_object('student_id', l.student_id, 'name', concat_ws(' ', l.first_name, l.last_name)) order by l.last_name, l.first_name)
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


create function completion_preview(p_term text) returns table (
  report_id uuid, as_of timestamptz, term text, crn text, subject text, number text, section text, title text,
  start_date date, payable_from date, payable boolean, instructor text, instructor_source text, tutor_id text, intake text, kind text, rate numeric, enrolled int, students jsonb)
language sql stable as $$
  with r as (select r.* from class_list_reports r
              where r.has_grades and exists (select 1 from class_list_rows l where l.report_id = r.id and l.term = p_term)
              order by r.as_of desc, r.has_grades desc limit 1),
  c as (
    select l.term, l.crn, min(l.subject) as subject, min(l.number) as number, min(l.section) as section, min(l.title) as title,
           min(l.start_date) as start_date, count(*)::int as enrolled
      from r join class_list_rows l on l.report_id = r.id
     where l.term = p_term
     group by l.term, l.crn
  )
  select r.id, r.as_of, c.term, c.crn, c.subject, c.number, c.section, c.title, c.start_date, c.start_date + 18,
         true,
         ci.instructor, ci.source, ci.tutor_id, ci.intake,
         case when k.kind = 'vocational' then 'completion_vocational' else 'completion' end, p.amount, c.enrolled,
         coalesce((
           select jsonb_agg(jsonb_build_object('student_id', l.student_id, 'name', concat_ws(' ', l.first_name, l.last_name)) order by l.last_name, l.first_name)
             from class_list_rows l
            where l.report_id = r.id and l.term = c.term and l.crn = c.crn
              and l.completed
              and not exists (select 1 from pay_run_lines x where x.term = l.term and x.crn = l.crn and x.student_id = l.student_id
                                and x.kind = 'completion')
         ), '[]'::jsonb)
    from r cross join c
    cross join lateral course_instructor(c.term, c.crn) ci
    left join course_kinds k on k.subject = c.subject and k.number = c.number
    left join pay_rates p on p.kind = case when k.kind = 'vocational' then 'completion_vocational' else 'completion' end
   order by 12, c.subject, c.number, c.section
$$;


create or replace function term_courses(p_term text) returns table (
  crn text, subject text, number text, section text, title text, instructor text, start_date date, end_date date,
  payable_from date, kind text, enrolled int, uploads int, paid_enrolment int, paid_completion int, registrar_enrolled int)
language sql stable as $$
  with latest as (select id from term_class_lists(p_term) limit 1),
  seen as (
    select l.crn, min(l.subject) as subject, min(l.number) as number, min(l.section) as section, min(l.title) as title,
           min(l.start_date) as start_date, max(l.end_date) as end_date, count(distinct l.report_id)::int as uploads
      from class_list_rows l where l.term = p_term group by l.crn
  )
  select s.crn, s.subject, s.number, s.section, coalesce(s.title, o.course), (select instructor from course_instructor(p_term, s.crn)),
         s.start_date, coalesce(s.end_date, o.end_date), baseline_for(p_term, s.start_date), coalesce(k.kind, 'faculty'),
         (select count(*)::int from class_list_rows l where l.report_id = (select id from latest) and l.term = p_term and l.crn = s.crn),
         s.uploads,
         (select count(*)::int from pay_run_lines x where x.term = p_term and x.crn = s.crn and x.kind <> 'completion'),
         (select count(*)::int from pay_run_lines x where x.term = p_term and x.crn = s.crn and x.kind = 'completion'),
         o.registrar_enrolled
    from seen s
    left join course_offerings o on o.term = p_term and o.crn = s.crn
    left join course_kinds k on k.subject = s.subject and k.number = s.number
   order by s.subject, s.number, s.section
$$;


create or replace function compare_class_lists(p_a uuid, p_b uuid, p_term text) returns table (crn text, course text, instructor text,
  student_id text, name text, change text)
language sql stable as $$
  with a as (select * from class_list_rows where report_id = p_a and term = p_term),
       b as (select * from class_list_rows where report_id = p_b and term = p_term),
       ch as (
    select b.crn, b.subject, b.number, b.section, b.student_id, concat_ws(' ', b.first_name, b.last_name) as name, 'added' as change
      from b where not exists (select 1 from a where a.crn = b.crn and a.student_id = b.student_id)
    union all
    select a.crn, a.subject, a.number, a.section, a.student_id, concat_ws(' ', a.first_name, a.last_name), 'dropped'
      from a where not exists (select 1 from b where b.crn = a.crn and b.student_id = a.student_id)
    union all
    select b.crn, b.subject, b.number, b.section, b.student_id, concat_ws(' ', b.first_name, b.last_name), 'completed'
      from b join a on a.crn = b.crn and a.student_id = b.student_id
     where b.completed and not a.completed
       and (select has_grades from class_list_reports where id = p_b)
  )
  select ch.crn, ch.subject || ' ' || ch.number || ' ' || ch.section, (select instructor from course_instructor(p_term, ch.crn)),
         ch.student_id, ch.name, ch.change
    from ch left join course_offerings o on o.term = p_term and o.crn = ch.crn
   order by 2, 6, 5
$$;


create function finalize_payment(p_report_id uuid, p_term text, p_late jsonb default '[]') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_run uuid;
  v_lines int;
  v_kind text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from archived_terms where term = p_term) then
    raise exception 'term % is archived', p_term;
  end if;
  if p_report_id is distinct from (select report_id from payment_preview(p_term) limit 1) then
    raise exception 'a newer class list was uploaded; review the report again';
  end if;
  if exists (select 1 from payment_preview(p_term) where jsonb_array_length(students) > 0 and rate is null) then
    raise exception 'a pay rate is not set; enter it in Settings first';
  end if;
  v_kind := case when exists (select 1 from pay_runs where term = p_term and kind = 'base') then 'new_learners' else 'base' end;
  if v_kind <> 'base' and jsonb_array_length(p_late) > 0 then
    raise exception 'late registrations can only be set aside when setting the base list';
  end if;

  insert into pay_runs (report_id, term, kind) values (p_report_id, p_term, v_kind) returning id into v_run;
  insert into pay_run_lines (run_id, term, crn, subject, number, section, title, start_date, instructor, student_id, name, kind, rate)
  select v_run, p.term, p.crn, p.subject, p.number, p.section, p.title, p.start_date, p.instructor, s->>'student_id', s->>'name', p.kind, p.rate
    from payment_preview(p_term) p cross join jsonb_array_elements(p.students) s
   where not exists (select 1 from jsonb_array_elements(p_late) x where x->>'crn' = p.crn and x->>'student_id' = s->>'student_id');
  get diagnostics v_lines = row_count;
  if v_lines = 0 then
    raise exception 'no new students to pay for';
  end if;
  insert into instructor_payments (run_id, instructor) select distinct v_run, instructor from pay_run_lines where run_id = v_run;
  insert into audit_log (action, target_id, detail)
  values ('payment_finalized', v_run, jsonb_build_object('report_id', p_report_id, 'term', p_term, 'kind', v_kind, 'late_set_aside', jsonb_array_length(p_late),
    'students', v_lines, 'total', (select sum(rate) from pay_run_lines where run_id = v_run)));
  return v_run;
end $$;


create function pay_run_summary(p_run uuid) returns table (
  instructor text, paid boolean, term text, crn text, subject text, number text, section text, start_date date,
  kind text, rate numeric, students int, amount numeric, tutor_id text, intake text)
language sql stable as $$
  select l.instructor, ip.paid, l.term, l.crn, min(l.subject), min(l.number), min(l.section), min(l.start_date),
         min(l.kind), min(l.rate), count(*)::int, sum(l.rate),
         (select tutor_id from course_instructor(l.term, l.crn)), (select intake from course_instructor(l.term, l.crn))
    from pay_run_lines l join instructor_payments ip on ip.run_id = l.run_id and ip.instructor = l.instructor
   where l.run_id = p_run
   group by l.instructor, ip.paid, l.term, l.crn
   order by l.instructor, 5, 6, 7
$$;


revoke execute on function course_instructor, import_payroll_memo, set_course_instructor, payment_preview, completion_preview,
  finalize_payment, pay_run_summary from public, anon;
grant execute on function course_instructor, import_payroll_memo, set_course_instructor, payment_preview, completion_preview,
  finalize_payment, pay_run_summary to authenticated;
