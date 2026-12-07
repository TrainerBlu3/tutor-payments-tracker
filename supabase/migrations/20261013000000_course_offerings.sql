-- Banner course offerings (uploaded once a term) give each course its start and end dates.
-- Brightspace course names end in CRN.TERM ("ICSW-119-P01-Human Devel/Lifespan-70314.202531"), which links the two.
-- Pay rule: payment 1 = the class list on start + 18 days; payment 2 = students new between that and end - 7 days.

create table course_offerings (
  term text not null,
  crn text not null,
  subject text,
  course text,
  section text,
  instructor text,
  dept text,
  start_date date not null,
  end_date date not null,
  registrar_enrolled int,
  imported_at timestamptz not null default now(),
  primary key (term, crn)
);
alter table course_offerings enable row level security;
create policy "signed in can read" on course_offerings for select to authenticated using (true);
grant select on course_offerings to authenticated, service_role;

-- The offering a tracked course belongs to, by the CRN.TERM at the end of its Brightspace name.
create function offering_of(p_name text) returns setof course_offerings language sql stable as $$
  select * from course_offerings o where p_name like '%-' || o.crn || '.' || o.term
$$;

-- p_rows: [{"term": "202630", "crn": "31007", "subject": "ENGL", ..., "start_date": "2026-09-09", "end_date": "2026-12-08"}, ...]
-- Re-uploading a term updates its rows. Returns how many rows were saved; logged.
create function import_offerings(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into course_offerings (term, crn, subject, course, section, instructor, dept, start_date, end_date, registrar_enrolled)
  select r.term, r.crn, r.subject, r.course, r.section, r.instructor, r.dept, r.start_date, r.end_date, r.registrar_enrolled
    from jsonb_to_recordset(p_rows) as r(term text, crn text, subject text, course text, section text, instructor text,
                                         dept text, start_date date, end_date date, registrar_enrolled int)
  on conflict (term, crn) do update set
    subject = excluded.subject, course = excluded.course, section = excluded.section, instructor = excluded.instructor,
    dept = excluded.dept, start_date = excluded.start_date, end_date = excluded.end_date,
    registrar_enrolled = excluded.registrar_enrolled, imported_at = now();
  get diagnostics v_count = row_count;
  insert into audit_log (action, detail)
  values ('offerings_imported', jsonb_build_object('rows', v_count,
    'terms', (select jsonb_agg(distinct r->>'term') from jsonb_array_elements(p_rows) r)));
  return v_count;
end $$;

revoke execute on function import_offerings from public, anon;
grant execute on function import_offerings to authenticated;

-- Same as before, plus: courses stop syncing once their offering has ended.
create or replace function next_course_to_sync() returns setof tracked_courses
language sql stable as $$
  select * from tracked_courses t
   where active
     and (last_synced_at is null
          or (last_synced_at at time zone 'America/Vancouver')::date < (now() at time zone 'America/Vancouver')::date)
     and not exists (select 1 from offering_of(t.name) o where o.end_date < (now() at time zone 'America/Vancouver')::date)
   order by last_synced_at nulls first
   limit 1
$$;

-- Each tracked course with an offering: its two pay dates and the scan used for each. A checkpoint uses the
-- last scan on or before its date; if the course wasn't scanned by then (added late), the first scan after it.
-- No scan is picked before the date arrives.
create function pay_schedule() returns table (
  org_unit_id bigint, course text, crn text, term text, instructor text, dept text,
  start_date date, end_date date, baseline_date date, final_date date, registrar_enrolled int,
  baseline_snapshot uuid, baseline_checked_at timestamptz, baseline_learners int,
  final_snapshot uuid, final_checked_at timestamptz, final_learners int,
  latest_learners int)
language sql stable as $$
  with c as (
    select t.org_unit_id, coalesce(t.display_name, t.name) as label, o.*,
           o.start_date + 18 as baseline_date, o.end_date - 7 as final_date
      from tracked_courses t cross join lateral offering_of(t.name) o
     where t.active
  ), checks as (
    select s.org_unit_id, s.id, k.checked_at, (k.checked_at at time zone 'America/Vancouver')::date as day
      from snapshot_checks k join snapshots s on s.id = k.snapshot_id
     where s.source = 'brightspace'
  ), today as (select (now() at time zone 'America/Vancouver')::date as d)
  select c.org_unit_id, c.label, c.crn, c.term, c.instructor, c.dept,
         c.start_date, c.end_date, c.baseline_date, c.final_date, c.registrar_enrolled,
         b.id, b.checked_at, (select count(*)::int from snapshot_members m where m.snapshot_id = b.id),
         f.id, f.checked_at, (select count(*)::int from snapshot_members m where m.snapshot_id = f.id),
         (select count(*)::int from snapshot_members m where m.snapshot_id =
            (select k.id from checks k where k.org_unit_id = c.org_unit_id order by k.checked_at desc limit 1))
    from c
    left join lateral (
      select * from (
        (select k.id, k.checked_at, 0 as pref from checks k
          where k.org_unit_id = c.org_unit_id and k.day <= c.baseline_date order by k.checked_at desc limit 1)
        union all
        (select k.id, k.checked_at, 1 from checks k
          where k.org_unit_id = c.org_unit_id and k.day > c.baseline_date order by k.checked_at limit 1)
      ) x order by pref limit 1
    ) b on c.baseline_date <= (select d from today)
    left join lateral (
      select * from (
        (select k.id, k.checked_at, 0 as pref from checks k
          where k.org_unit_id = c.org_unit_id and k.day <= c.final_date order by k.checked_at desc limit 1)
        union all
        (select k.id, k.checked_at, 1 from checks k
          where k.org_unit_id = c.org_unit_id and k.day > c.final_date order by k.checked_at limit 1)
      ) x order by pref limit 1
    ) f on c.final_date <= (select d from today)
   order by c.label
$$;

revoke execute on function pay_schedule from public, anon;
grant execute on function pay_schedule to authenticated;
