-- The baseline (the "stable list" date) is set per term instead of being start + 18 days. It changes yearly: for
-- Fall 2026 it's Sept 21. Learners who withdraw on or before it are never paid for; anyone on the list at the
-- baseline is paid for in the base list, even if they drop afterwards. A term without a baseline set falls back to
-- start + 18 days, and the app asks for one.
-- Also: when a graded and an ungraded class list share the same "data as of", the graded one now wins consistently.

create table term_baselines (
  term text primary key,
  baseline_date date not null,
  set_at timestamptz not null default now(),
  set_by uuid default auth.uid() references auth.users
);
alter table term_baselines enable row level security;
create policy "signed in can read" on term_baselines for select to authenticated using (true);
grant select on term_baselines to authenticated, service_role;

create function baseline_for(p_term text, p_start date) returns date language sql stable as $$
  select coalesce((select baseline_date from term_baselines where term = p_term), p_start + 18)
$$;

create function set_term_baseline(p_term text, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old date;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_date is null then
    raise exception 'pick a baseline date';
  end if;
  if exists (select 1 from pay_runs where term = p_term and kind = 'base') then
    raise exception 'the base list for % is already set; undo it before changing the baseline', p_term;
  end if;
  select baseline_date into v_old from term_baselines where term = p_term;
  insert into term_baselines (term, baseline_date) values (p_term, p_date)
  on conflict (term) do update set baseline_date = excluded.baseline_date, set_at = now(), set_by = auth.uid();
  insert into audit_log (action, detail)
  values ('baseline_set', jsonb_build_object('term', p_term, 'from', v_old, 'to', p_date));
end $$;

create or replace function payment_preview(p_term text) returns table (
  report_id uuid, as_of timestamptz, term text, crn text, subject text, number text, section text, title text,
  start_date date, payable_from date, payable boolean, instructor text, instructor_source text, kind text, rate numeric, enrolled int, students jsonb)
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
         coalesce(o.instructor, nullif(array_to_string(t.instructors, ' / '), ''), 'Unknown instructor'),
         case when o.instructor is not null then 'banner' when cardinality(t.instructors) > 0 then 'brightspace' end,
         coalesce(k.kind, 'faculty'), p.amount, c.enrolled,
         case when baseline_for(c.term, c.start_date) <= (r.as_of at time zone 'America/Vancouver')::date then coalesce((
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
  select s.crn, s.subject, s.number, s.section, coalesce(s.title, o.course), coalesce(o.instructor, 'Unknown instructor'),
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


-- The purge also clears baseline dates.
create or replace function purge_payment_data(p_confirm text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_counts jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_confirm is distinct from 'PURGE' then
    raise exception 'type PURGE to confirm';
  end if;
  v_counts := jsonb_build_object(
    'class_lists', (select count(*) from class_list_reports),
    'payment_reports', (select count(*) from pay_runs),
    'students_paid_for', (select count(*) from pay_run_lines),
    'offerings', (select count(*) from course_offerings));

  alter table pay_run_lines disable trigger append_only;
  alter table class_list_rows disable trigger append_only;
  delete from instructor_payments where true;
  delete from pay_run_lines where true;
  delete from pay_runs where true;
  delete from class_list_rows where true;
  delete from class_list_reports where true;
  delete from course_offerings where true;
  delete from course_kinds where true;
  delete from archived_terms where true;
  delete from term_baselines where true;
  alter table pay_run_lines enable trigger append_only;
  alter table class_list_rows enable trigger append_only;

  insert into audit_log (action, detail) values ('payment_data_purged', v_counts);
  return v_counts;
end $$;

revoke execute on function set_term_baseline from public, anon;
grant execute on function set_term_baseline to authenticated;
