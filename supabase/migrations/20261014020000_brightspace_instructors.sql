-- Instructor names from Brightspace, as a fallback for the Payments tab: the nightly sync now keeps the names of a
-- course's active instructors (it already received them and skipped them). Banner's Course offerings report still wins;
-- a Brightspace name is used only for a course with no offering row, and is labelled as such.
-- A Brightspace course is matched to a Banner CRN by the CRN.TERM at the end of its name, so only tracked courses get one.

alter table tracked_courses add column instructors text[] not null default '{}';

drop function payment_preview();

create function payment_preview() returns table (
  report_id uuid, as_of timestamptz, term text, crn text, subject text, number text, section text, title text,
  start_date date, payable_from date, payable boolean, instructor text, instructor_source text, kind text, rate numeric, enrolled int, students jsonb)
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

revoke execute on function payment_preview from public, anon;
grant execute on function payment_preview to authenticated;
