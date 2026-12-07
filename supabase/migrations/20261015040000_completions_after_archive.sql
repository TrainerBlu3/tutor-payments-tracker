-- Late grades are common (extensions can run a full term), so completion fees must stay payable after a term is archived.
-- Archiving now closes a term for registration payments only (base list and new learners); completions always go through.

create or replace function finalize_completions(p_report_id uuid, p_term text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_run uuid;
  v_lines int;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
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
