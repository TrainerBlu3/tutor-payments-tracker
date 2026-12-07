-- Payments from Banner class lists, run whenever someone chooses.
-- 1. Upload Banner's Multi-Class List (.xlsx) as often as wanted; each upload is dated by the report's own "Data as of".
-- 2. A payment report covers the latest upload: in each course past its add/drop window (start + 18 days),
--    the students not paid for in any earlier finalized report. Previewing changes nothing.
-- 3. Finalizing records those students as paid, once and for all (a unique index makes that hold in the database).
-- 4. Each instructor in a finalized report is marked unpaid until someone marks them paid.
-- Replaces the fixed day-18 / end-7 checkpoints (pay_schedule).

drop function pay_schedule();

create table class_list_reports (
  id uuid primary key default gen_random_uuid(),
  as_of timestamptz not null unique,              -- "Data as of" in the report title; the same report can't be loaded twice
  uploaded_by uuid default auth.uid() references auth.users,
  uploaded_at timestamptz not null default now(),
  enrolments int not null
);

-- Final grades are in the report but deliberately not stored: pay doesn't need them.
create table class_list_rows (
  report_id uuid not null references class_list_reports,
  term text not null,
  crn text not null,
  subject text,
  number text,
  title text,
  section text,
  student_id text not null,
  first_name text,
  last_name text,
  email text,
  start_date date not null,
  end_date date,
  primary key (report_id, term, crn, student_id)
);

-- Which rate a course is paid at, by subject and number so it carries over between terms. Unlisted = faculty.
create table course_kinds (
  subject text not null,
  number text not null,
  kind text not null check (kind in ('faculty', 'vocational')),
  primary key (subject, number)
);

create table pay_runs (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references class_list_reports,
  created_by uuid default auth.uid() references auth.users,
  created_at timestamptz not null default now()
);

-- One row per student paid for; the rate is frozen at finalize time.
create table pay_run_lines (
  run_id uuid not null references pay_runs,
  term text not null,
  crn text not null,
  subject text,
  number text,
  section text,
  title text,
  start_date date,
  instructor text not null,
  student_id text not null,
  name text,
  kind text not null,
  rate numeric(10, 2) not null,
  primary key (run_id, term, crn, student_id)
);
create unique index paid_once on pay_run_lines (term, crn, student_id);

create table instructor_payments (
  run_id uuid not null references pay_runs,
  instructor text not null,
  paid boolean not null default false,
  changed_at timestamptz,
  changed_by uuid references auth.users,
  primary key (run_id, instructor)
);

create trigger append_only before update or delete on class_list_rows for each row execute function forbid_change();
create trigger append_only before update or delete on pay_run_lines for each row execute function forbid_change();

alter table class_list_reports enable row level security;
alter table class_list_rows enable row level security;
alter table course_kinds enable row level security;
alter table pay_runs enable row level security;
alter table pay_run_lines enable row level security;
alter table instructor_payments enable row level security;
create policy "signed in can read" on class_list_reports for select to authenticated using (true);
create policy "signed in can read" on class_list_rows for select to authenticated using (true);
create policy "signed in can read" on course_kinds for select to authenticated using (true);
create policy "signed in can read" on pay_runs for select to authenticated using (true);
create policy "signed in can read" on pay_run_lines for select to authenticated using (true);
create policy "signed in can read" on instructor_payments for select to authenticated using (true);
grant select on class_list_reports, class_list_rows, course_kinds, pay_runs, pay_run_lines, instructor_payments to authenticated, service_role;

-- p_as_of: the report's "Data as of", local Pacific time without zone ("2026-10-14T07:03:51").
-- p_rows: [{"term", "crn", "subject", "number", "title", "section", "student_id", "first_name", "last_name", "email", "start_date", "end_date"}, ...]
create function import_class_list(p_as_of text, p_rows jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_as_of timestamptz := p_as_of::timestamp at time zone 'America/Vancouver';
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from class_list_reports where as_of = v_as_of) then
    raise exception 'this class list (data as of %) was already uploaded', p_as_of;
  end if;
  insert into class_list_reports (as_of, enrolments) values (v_as_of, jsonb_array_length(p_rows)) returning id into v_id;
  insert into class_list_rows (report_id, term, crn, subject, number, title, section, student_id, first_name, last_name, email, start_date, end_date)
  select distinct on (r.term, r.crn, r.student_id)
         v_id, r.term, r.crn, r.subject, r.number, r.title, r.section, r.student_id, r.first_name, r.last_name, r.email, r.start_date, r.end_date
    from jsonb_to_recordset(p_rows) as r(term text, crn text, subject text, number text, title text, section text, student_id text,
                                         first_name text, last_name text, email text, start_date date, end_date date);
  insert into audit_log (action, target_id, detail)
  values ('class_list_imported', v_id, jsonb_build_object('as_of', v_as_of, 'rows', jsonb_array_length(p_rows)));
  return v_id;
end $$;

-- The payment report for the latest class list: one row per course in it. payable = past its add/drop window;
-- students = the ones not paid for yet (empty while not payable). Rate is null when that kind's rate isn't set.
create function payment_preview() returns table (
  report_id uuid, as_of timestamptz, term text, crn text, subject text, number text, section text, title text,
  start_date date, payable_from date, payable boolean, instructor text, kind text, rate numeric, enrolled int, students jsonb)
language sql stable as $$
  with r as (select * from class_list_reports order by as_of desc limit 1),
  c as (
    select l.term, l.crn, min(l.subject) as subject, min(l.number) as number, min(l.section) as section, min(l.title) as title,
           min(l.start_date) as start_date, count(*)::int as enrolled
      from r join class_list_rows l on l.report_id = r.id
     group by l.term, l.crn
  )
  select r.id, r.as_of, c.term, c.crn, c.subject, c.number, c.section, c.title, c.start_date, c.start_date + 18,
         c.start_date + 18 <= (r.as_of at time zone 'America/Vancouver')::date,
         coalesce((select o.instructor from course_offerings o where o.term = c.term and o.crn = c.crn), 'Unknown instructor'),
         coalesce(k.kind, 'faculty'), p.amount, c.enrolled,
         case when c.start_date + 18 <= (r.as_of at time zone 'America/Vancouver')::date then coalesce((
           select jsonb_agg(jsonb_build_object('student_id', l.student_id, 'name', concat_ws(' ', l.first_name, l.last_name)) order by l.last_name, l.first_name)
             from class_list_rows l
            where l.report_id = r.id and l.term = c.term and l.crn = c.crn
              and not exists (select 1 from pay_run_lines x where x.term = l.term and x.crn = l.crn and x.student_id = l.student_id)
         ), '[]'::jsonb) else '[]'::jsonb end
    from r cross join c
    left join course_kinds k on k.subject = c.subject and k.number = c.number
    left join pay_rates p on p.kind = coalesce(k.kind, 'faculty')
   order by 12, c.subject, c.number, c.section
$$;

-- Records the current preview as paid. p_report_id must still be the latest upload, so what gets finalized is what was reviewed.
create function finalize_payment(p_report_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_run uuid;
  v_lines int;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_report_id is distinct from (select id from class_list_reports order by as_of desc limit 1) then
    raise exception 'a newer class list was uploaded; review the report again';
  end if;
  if exists (select 1 from payment_preview() where jsonb_array_length(students) > 0 and rate is null) then
    raise exception 'a pay rate is not set; enter it in Settings first';
  end if;

  insert into pay_runs (report_id) values (p_report_id) returning id into v_run;
  insert into pay_run_lines (run_id, term, crn, subject, number, section, title, start_date, instructor, student_id, name, kind, rate)
  select v_run, p.term, p.crn, p.subject, p.number, p.section, p.title, p.start_date, p.instructor, s->>'student_id', s->>'name', p.kind, p.rate
    from payment_preview() p cross join jsonb_array_elements(p.students) s;
  get diagnostics v_lines = row_count;
  if v_lines = 0 then
    raise exception 'no new students to pay for';
  end if;
  insert into instructor_payments (run_id, instructor) select distinct v_run, instructor from pay_run_lines where run_id = v_run;
  insert into audit_log (action, target_id, detail)
  values ('payment_finalized', v_run, jsonb_build_object('report_id', p_report_id, 'students', v_lines,
    'total', (select sum(rate) from pay_run_lines where run_id = v_run)));
  return v_run;
end $$;

-- Per instructor per course in a finalized report (also what the payroll memo is built from).
create function pay_run_summary(p_run uuid) returns table (
  instructor text, paid boolean, term text, crn text, subject text, number text, section text, start_date date,
  kind text, rate numeric, students int, amount numeric)
language sql stable as $$
  select l.instructor, ip.paid, l.term, l.crn, min(l.subject), min(l.number), min(l.section), min(l.start_date),
         min(l.kind), min(l.rate), count(*)::int, sum(l.rate)
    from pay_run_lines l join instructor_payments ip on ip.run_id = l.run_id and ip.instructor = l.instructor
   where l.run_id = p_run
   group by l.instructor, ip.paid, l.term, l.crn
   order by l.instructor, 5, 6, 7
$$;

-- Every student in a finalized report, as CSV (no row limit, unlike reading the table through the API).
create function export_pay_run(p_run uuid) returns text language plpgsql as $$
declare
  v_rows text;
begin
  select string_agg(concat_ws(',', csv_field(instructor), csv_field(subject || ' ' || number || ' ' || section), csv_field(crn),
                              csv_field(student_id), csv_field(name), csv_field(kind), rate), E'\n'
                    order by instructor, subject, number, section, name)
    into v_rows from pay_run_lines where run_id = p_run;
  if v_rows is null then
    raise exception 'payment report not found';
  end if;
  insert into audit_log (action, target_id, detail) values ('csv_exported', p_run, jsonb_build_object('kind', 'pay_run'));
  return 'Instructor,Course,CRN,Student ID,Name,Rate type,Rate' || E'\n' || v_rows || E'\n';
end $$;

create function set_instructor_paid(p_run uuid, p_instructor text, p_paid boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  update instructor_payments set paid = p_paid, changed_at = now(), changed_by = auth.uid()
   where run_id = p_run and instructor = p_instructor;
  if not found then
    raise exception 'instructor is not in this payment report';
  end if;
  insert into audit_log (action, target_id, detail)
  values (case when p_paid then 'instructor_marked_paid' else 'instructor_marked_unpaid' end, p_run,
          jsonb_build_object('instructor', p_instructor));
end $$;

create function set_course_kind(p_subject text, p_number text, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into course_kinds (subject, number, kind) values (p_subject, p_number, p_kind)
  on conflict (subject, number) do update set kind = excluded.kind;
  insert into audit_log (action, detail)
  values ('course_kind_set', jsonb_build_object('subject', p_subject, 'number', p_number, 'kind', p_kind));
end $$;

revoke execute on function import_class_list, payment_preview, finalize_payment, pay_run_summary, export_pay_run,
  set_instructor_paid, set_course_kind from public, anon;
grant execute on function import_class_list, payment_preview, finalize_payment, pay_run_summary, export_pay_run,
  set_instructor_paid, set_course_kind to authenticated;
