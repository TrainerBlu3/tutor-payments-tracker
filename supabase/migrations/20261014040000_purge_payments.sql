-- Purge for testing: clears everything the Payments tab has stored, so a fresh real run can start.
-- Removes class list uploads, payment reports (including finalized ones and their paid flags), course offerings and
-- rate types. Keeps pay rates, Brightspace courses and scans, and the audit log, which records the purge and its counts.
-- The app asks the user to type PURGE first; the function also requires it.

create function purge_payment_data(p_confirm text) returns jsonb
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
  delete from instructor_payments;
  delete from pay_run_lines;
  delete from pay_runs;
  delete from class_list_rows;
  delete from class_list_reports;
  delete from course_offerings;
  delete from course_kinds;
  alter table pay_run_lines enable trigger append_only;
  alter table class_list_rows enable trigger append_only;

  insert into audit_log (action, detail) values ('payment_data_purged', v_counts);
  return v_counts;
end $$;

revoke execute on function purge_payment_data from public, anon;
grant execute on function purge_payment_data to authenticated;
