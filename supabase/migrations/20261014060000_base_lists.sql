-- Payments per term, in two kinds: the term's base list (payment 1: everyone enrolled in the chosen class list) and
-- new-learner payments after it (students in neither the base nor an earlier payment). One base per term; it can be
-- undone only while no new-learner payment follows it. At term end the term is archived: kept, read-only, out of the way.

alter table pay_runs add column term text;
alter table pay_runs add column kind text not null default 'new_learners' check (kind in ('base', 'new_learners'));
update pay_runs r set term = (select min(term) from pay_run_lines l where l.run_id = r.id) where term is null;
-- Earlier runs (before this change) count as each term's base when they came first.
update pay_runs r set kind = 'base'
 where r.created_at = (select min(x.created_at) from pay_runs x where x.term = r.term);
create unique index one_base_per_term on pay_runs (term) where kind = 'base';

create table archived_terms (
  term text primary key,
  archived_at timestamptz not null default now(),
  archived_by uuid default auth.uid() references auth.users
);
alter table archived_terms enable row level security;
create policy "signed in can read" on archived_terms for select to authenticated using (true);
grant select on archived_terms to authenticated, service_role;

-- Terms seen in uploaded class lists, newest first, with their state.
create function payment_terms() returns table (term text, archived boolean, has_base boolean, latest_as_of timestamptz)
language sql stable as $$
  select l.term, exists (select 1 from archived_terms a where a.term = l.term),
         exists (select 1 from pay_runs p where p.term = l.term and p.kind = 'base'), max(r.as_of)
    from class_list_rows l join class_list_reports r on r.id = l.report_id
   group by l.term
   order by l.term desc
$$;

-- Same as before, for one term, from the latest class list that has that term.
drop function finalize_payment(uuid);
drop function payment_preview();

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
              and not exists (select 1 from pay_run_lines x where x.term = l.term and x.crn = l.crn and x.student_id = l.student_id)
         ), '[]'::jsonb) else '[]'::jsonb end
    from r cross join c
    left join course_offerings o on o.term = c.term and o.crn = c.crn
    left join lateral (select t.instructors from tracked_courses t
                        where t.name like '%-' || c.crn || '.' || c.term and cardinality(t.instructors) > 0 limit 1) t on true
    left join course_kinds k on k.subject = c.subject and k.number = c.number
    left join pay_rates p on p.kind = coalesce(k.kind, 'faculty')
   order by 12, c.subject, c.number, c.section
$$;

-- Records the term's current preview: as its base list if it has none yet, otherwise as a new-learner payment.
-- p_report_id must still be the latest class list for the term, so what gets finalized is what was reviewed.
create function finalize_payment(p_report_id uuid, p_term text) returns uuid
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

  insert into pay_runs (report_id, term, kind) values (p_report_id, p_term, v_kind) returning id into v_run;
  insert into pay_run_lines (run_id, term, crn, subject, number, section, title, start_date, instructor, student_id, name, kind, rate)
  select v_run, p.term, p.crn, p.subject, p.number, p.section, p.title, p.start_date, p.instructor, s->>'student_id', s->>'name', p.kind, p.rate
    from payment_preview(p_term) p cross join jsonb_array_elements(p.students) s;
  get diagnostics v_lines = row_count;
  if v_lines = 0 then
    raise exception 'no new students to pay for';
  end if;
  insert into instructor_payments (run_id, instructor) select distinct v_run, instructor from pay_run_lines where run_id = v_run;
  insert into audit_log (action, target_id, detail)
  values ('payment_finalized', v_run, jsonb_build_object('report_id', p_report_id, 'term', p_term, 'kind', v_kind,
    'students', v_lines, 'total', (select sum(rate) from pay_run_lines where run_id = v_run)));
  return v_run;
end $$;

-- Undo a base list set by mistake, only while nothing has been paid after it.
create function undo_base_list(p_term text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_run uuid;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select id into v_run from pay_runs where term = p_term and kind = 'base';
  if v_run is null then
    raise exception 'term % has no base list', p_term;
  end if;
  if exists (select 1 from pay_runs where term = p_term and kind = 'new_learners') then
    raise exception 'new-learner payments already follow this base list; it can no longer be undone';
  end if;
  if exists (select 1 from archived_terms where term = p_term) then
    raise exception 'term % is archived', p_term;
  end if;
  insert into audit_log (action, target_id, detail)
  values ('base_list_undone', v_run, jsonb_build_object('term', p_term,
    'students', (select count(*) from pay_run_lines where run_id = v_run)));
  alter table pay_run_lines disable trigger append_only;
  delete from pay_run_lines where run_id = v_run;
  alter table pay_run_lines enable trigger append_only;
  delete from instructor_payments where run_id = v_run;
  delete from pay_runs where id = v_run;
end $$;

create function set_term_archived(p_term text, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_archived then
    insert into archived_terms (term) values (p_term) on conflict do nothing;
  else
    delete from archived_terms where term = p_term;
  end if;
  insert into audit_log (action, detail)
  values (case when p_archived then 'term_archived' else 'term_restored' end, jsonb_build_object('term', p_term));
end $$;

-- The purge also clears archived terms.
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
  alter table pay_run_lines enable trigger append_only;
  alter table class_list_rows enable trigger append_only;

  insert into audit_log (action, detail) values ('payment_data_purged', v_counts);
  return v_counts;
end $$;

revoke execute on function payment_terms, payment_preview, finalize_payment, undo_base_list, set_term_archived from public, anon;
grant execute on function payment_terms, payment_preview, finalize_payment, undo_base_list, set_term_archived to authenticated;
