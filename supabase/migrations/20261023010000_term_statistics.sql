-- Statistics for a term, from the base list's class list onward (or the first upload, before a base list exists):
-- what changed between each upload and the next. Per course: registrations at the start and now, drops, students who
-- dropped and came back (re-registered), late registrations (not on the starting list), completions now. Plus every
-- change, upload by upload, for the activity timeline. Uses only the uploaded class lists; reads like term_courses.

create function term_statistics(p_term text) returns jsonb
language sql stable as $$
  with base as (
    select l.as_of from pay_runs r join class_list_reports l on l.id = r.report_id where r.term = p_term and r.kind = 'base'
  ),
  reps as (
    select t.id, t.as_of, row_number() over (order by t.as_of, t.has_grades) as n
      from term_class_lists(p_term) t
     where t.as_of >= coalesce((select as_of from base), '-infinity')
  ),
  rows_ as (
    select r.n, r.as_of, l.crn, l.student_id, concat_ws(' ', l.first_name, l.last_name) as name, l.completed,
           l.subject || ' ' || l.number || ' ' || l.section as course
      from reps r join class_list_rows l on l.report_id = r.id and l.term = p_term
  ),
  -- What changed from each upload to the next.
  changes as (
    select b.n, b.as_of, b.crn, b.course, b.student_id, b.name, 'added' as change
      from rows_ b where b.n > 1 and not exists (select 1 from rows_ a where a.n = b.n - 1 and a.crn = b.crn and a.student_id = b.student_id)
    union all
    select a.n + 1, (select as_of from reps where n = a.n + 1), a.crn, a.course, a.student_id, a.name, 'dropped'
      from rows_ a where a.n < (select max(n) from reps)
       and not exists (select 1 from rows_ b where b.n = a.n + 1 and b.crn = a.crn and b.student_id = a.student_id)
  ),
  -- An "added" for someone who dropped from that course earlier is a re-registration, not a late registration.
  events as (
    select c.*, (c.change = 'added' and exists (select 1 from changes d where d.change = 'dropped' and d.crn = c.crn
                   and d.student_id = c.student_id and d.n < c.n)) as readd
      from changes c
  ),
  first_n as (select 1 as n),
  last_n as (select max(n) as n from reps),
  courses as (
    select r.crn, min(r.course) as course,
           count(distinct r.student_id) filter (where r.n = 1) as at_start,
           count(distinct r.student_id) filter (where r.n = (select n from last_n)) as now,
           count(distinct r.student_id) filter (where r.n = (select n from last_n) and r.completed) as completed,
           (select count(*) from events e where e.crn = r.crn and e.change = 'dropped') as drops,
           (select count(distinct e.student_id) from events e where e.crn = r.crn and e.readd) as reregistered,
           (select count(distinct e.student_id) from events e where e.crn = r.crn and e.change = 'added' and not e.readd
              and not exists (select 1 from rows_ s where s.n = 1 and s.crn = e.crn and s.student_id = e.student_id)) as late
      from rows_ r group by r.crn
  )
  select jsonb_build_object(
    'since', (select as_of from reps where n = 1),
    'from_base', exists (select 1 from base),
    'uploads', (select count(*) from reps),
    'courses', coalesce((select jsonb_agg(jsonb_build_object('crn', c.crn, 'course', c.course,
                 'tutor', (select ci.instructor from course_instructor(p_term, c.crn) ci limit 1),
                 'at_start', c.at_start, 'now', c.now, 'completed', c.completed, 'drops', c.drops,
                 'reregistered', c.reregistered, 'late', c.late) order by c.course) from courses c), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('as_of', e.as_of, 'crn', e.crn, 'course', e.course,
                 'student_id', e.student_id, 'name', e.name, 'change', case when e.readd then 're-registered' else e.change end)
                 order by e.as_of desc, e.course, e.change, e.name) from events e), '[]')
  )
$$;

revoke execute on function term_statistics from public, anon;
grant execute on function term_statistics to authenticated;
