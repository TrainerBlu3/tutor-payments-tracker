-- Courses and Compare on Banner uploads (Brightspace stays available on the side).
-- term_courses: every course in the term's uploads with its instructor, dates, latest head count, rate type and what's
--   been paid. course_history / course_learners: one course over time and each learner's payment status.
-- term_class_lists / compare_class_lists: pick two uploads and see who was added, dropped or newly completed.

-- The class lists uploaded for a term, newest first.
create function term_class_lists(p_term text) returns table (id uuid, as_of timestamptz, has_grades boolean, enrolments int)
language sql stable as $$
  select r.id, r.as_of, r.has_grades, count(*)::int
    from class_list_reports r join class_list_rows l on l.report_id = r.id and l.term = p_term
   group by r.id
   order by r.as_of desc, r.has_grades desc
$$;

create function term_courses(p_term text) returns table (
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
         s.start_date, coalesce(s.end_date, o.end_date), s.start_date + 18, coalesce(k.kind, 'faculty'),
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

-- One course in each upload: head count, and who joined or left since the previous upload.
create function course_history(p_term text, p_crn text) returns table (report_id uuid, as_of timestamptz, has_grades boolean,
  enrolled int, added int, dropped int, completed int)
language sql stable as $$
  with r as (
    select r.id, r.as_of, r.has_grades, row_number() over (order by r.as_of, r.has_grades) as n
      from class_list_reports r where exists (select 1 from class_list_rows l where l.report_id = r.id and l.term = p_term and l.crn = p_crn)
  )
  select r.id, r.as_of, r.has_grades,
         (select count(*)::int from class_list_rows l where l.report_id = r.id and l.term = p_term and l.crn = p_crn),
         (select count(*)::int from class_list_rows l where l.report_id = r.id and l.term = p_term and l.crn = p_crn
            and not exists (select 1 from r p join class_list_rows m on m.report_id = p.id
                             where p.n = r.n - 1 and m.term = p_term and m.crn = p_crn and m.student_id = l.student_id)
            and r.n > 1),
         (select count(*)::int from r p join class_list_rows m on m.report_id = p.id
           where p.n = r.n - 1 and m.term = p_term and m.crn = p_crn
             and not exists (select 1 from class_list_rows l where l.report_id = r.id and l.term = p_term and l.crn = p_crn and l.student_id = m.student_id)),
         (select count(*)::int from class_list_rows l where l.report_id = r.id and l.term = p_term and l.crn = p_crn and l.completed)
    from r
   order by r.as_of desc, r.has_grades desc
$$;

-- Every learner ever seen in the course: whether they're in the latest upload, and when they were paid for.
create function course_learners(p_term text, p_crn text) returns table (student_id text, name text, email text,
  in_latest boolean, first_seen timestamptz, completed boolean, enrolment_paid_at timestamptz, enrolment_kind text,
  completion_paid_at timestamptz)
language sql stable as $$
  with latest as (
    select r.id from class_list_reports r
     where exists (select 1 from class_list_rows l where l.report_id = r.id and l.term = p_term and l.crn = p_crn)
     order by r.as_of desc, r.has_grades desc limit 1
  ),
  rows as (
    select l.*, r.as_of from class_list_rows l join class_list_reports r on r.id = l.report_id where l.term = p_term and l.crn = p_crn
  )
  select x.student_id,
         (select concat_ws(' ', y.first_name, y.last_name) from rows y where y.student_id = x.student_id order by y.as_of desc limit 1),
         (select y.email from rows y where y.student_id = x.student_id order by y.as_of desc limit 1),
         exists (select 1 from rows y where y.student_id = x.student_id and y.report_id = (select id from latest)),
         min(x.as_of), bool_or(x.completed),
         (select p.created_at from pay_run_lines pl join pay_runs p on p.id = pl.run_id
           where pl.term = p_term and pl.crn = p_crn and pl.student_id = x.student_id and pl.kind <> 'completion'),
         (select p.kind from pay_run_lines pl join pay_runs p on p.id = pl.run_id
           where pl.term = p_term and pl.crn = p_crn and pl.student_id = x.student_id and pl.kind <> 'completion'),
         (select p.created_at from pay_run_lines pl join pay_runs p on p.id = pl.run_id
           where pl.term = p_term and pl.crn = p_crn and pl.student_id = x.student_id and pl.kind = 'completion')
    from rows x
   group by x.student_id
   order by 2
$$;

-- Two uploads compared (p_a older): learners added, dropped, or with a grade above 0 that they didn't have before.
create function compare_class_lists(p_a uuid, p_b uuid, p_term text) returns table (crn text, course text, instructor text,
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
  select ch.crn, ch.subject || ' ' || ch.number || ' ' || ch.section, coalesce(o.instructor, 'Unknown instructor'),
         ch.student_id, ch.name, ch.change
    from ch left join course_offerings o on o.term = p_term and o.crn = ch.crn
   order by 2, 6, 5
$$;

revoke execute on function term_class_lists, term_courses, course_history, course_learners, compare_class_lists from public, anon;
grant execute on function term_class_lists, term_courses, course_history, course_learners, compare_class_lists to authenticated;
