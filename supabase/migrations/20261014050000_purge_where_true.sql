-- Supabase blocks DELETE without a WHERE clause (safeupdate), even inside functions, so the purge failed with
-- "DELETE requires a WHERE clause". Same function, each delete now says "where true".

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
  alter table pay_run_lines enable trigger append_only;
  alter table class_list_rows enable trigger append_only;

  insert into audit_log (action, detail) values ('payment_data_purged', v_counts);
  return v_counts;
end $$;
