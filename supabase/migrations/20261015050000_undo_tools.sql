-- Go-back tools for mistakes (each one logged with what it removed):
-- delete_class_list: remove an uploaded class list that no payment was built from (wrong file, wrong term, missing courses).
-- undo_last_payment: remove a term's most recent payment (any kind) while none of its instructors is marked paid; its
--   learners count as unpaid again and reappear in the next report. Earlier payments can't be undone out of order.

create function delete_class_list(p_report_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r class_list_reports;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select * into r from class_list_reports where id = p_report_id;
  if r.id is null then
    raise exception 'class list not found';
  end if;
  if exists (select 1 from pay_runs where report_id = p_report_id) then
    raise exception 'a payment was built from this class list; undo that payment first';
  end if;
  insert into audit_log (action, target_id, detail)
  values ('class_list_deleted', p_report_id, jsonb_build_object('as_of', r.as_of, 'enrolments', r.enrolments, 'has_grades', r.has_grades));
  alter table class_list_rows disable trigger append_only;
  delete from class_list_rows where report_id = p_report_id;
  alter table class_list_rows enable trigger append_only;
  delete from class_list_reports where id = p_report_id;
end $$;

create function undo_last_payment(p_term text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_run pay_runs;
  v_lines int;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select * into v_run from pay_runs where term = p_term order by created_at desc limit 1;
  if v_run.id is null then
    raise exception 'term % has no payments', p_term;
  end if;
  if exists (select 1 from instructor_payments where run_id = v_run.id and paid) then
    raise exception 'an instructor in this payment is already marked paid; mark them unpaid first if it really was a mistake';
  end if;
  select count(*) into v_lines from pay_run_lines where run_id = v_run.id;
  insert into audit_log (action, target_id, detail)
  values ('payment_undone', v_run.id, jsonb_build_object('term', p_term, 'kind', v_run.kind, 'students', v_lines,
    'total', (select sum(rate) from pay_run_lines where run_id = v_run.id), 'finalized_at', v_run.created_at));
  alter table pay_run_lines disable trigger append_only;
  delete from pay_run_lines where run_id = v_run.id;
  alter table pay_run_lines enable trigger append_only;
  delete from instructor_payments where run_id = v_run.id;
  delete from pay_runs where id = v_run.id;
  return jsonb_build_object('kind', v_run.kind, 'students', v_lines);
end $$;

revoke execute on function delete_class_list, undo_last_payment from public, anon;
grant execute on function delete_class_list, undo_last_payment to authenticated;
