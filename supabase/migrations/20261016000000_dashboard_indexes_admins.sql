-- 1. term_dashboard: everything the Payments tab shows for a term in one call (it used to take 8 calls plus one per
--    payment). Runs as the caller, so the same row-level security applies.
-- 2. Indexes for lookups that grow with every upload: class-list rows by course, the audit log by payment.
-- 3. App admins: only listed users can purge payment data. Add yourselves after running this file:
--      insert into app_admins (user_id) select id from auth.users where email in ('you@example.com', 'teammate@example.com');

create table app_admins (
  user_id uuid primary key references auth.users,
  added_at timestamptz not null default now()
);
alter table app_admins enable row level security;
create policy "see own" on app_admins for select to authenticated using (user_id = auth.uid());
grant select on app_admins to authenticated;

create function term_dashboard(p_term text) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'preview', coalesce((select jsonb_agg(p) from payment_preview(p_term) p), '[]'),
    'completions', coalesce((select jsonb_agg(c) from completion_preview(p_term) c), '[]'),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'created_at', r.created_at, 'kind', r.kind, 'report_id', r.report_id,
                       'report', jsonb_build_object('as_of', l.as_of)) order by r.created_at)
                      from pay_runs r join class_list_reports l on l.id = r.report_id where r.term = p_term), '[]'),
    'summaries', coalesce((select jsonb_object_agg(r.id, coalesce((select jsonb_agg(s) from pay_run_summary(r.id) s), '[]'))
                           from pay_runs r where r.term = p_term), '{}'),
    'trail', coalesce((select jsonb_agg(t) from payment_trail(p_term) t), '[]'),
    'baseline', (select baseline_date from term_baselines where term = p_term),
    'paid_counts', coalesce((select jsonb_object_agg(crn, paid_count) from course_instructors where term = p_term and paid_count is not null), '{}'),
    'uploads', coalesce((select jsonb_agg(u) from term_class_lists(p_term) u), '[]'),
    'is_admin', exists (select 1 from app_admins where user_id = auth.uid())
  )
$$;

create index class_list_rows_course on class_list_rows (term, crn);
create index audit_log_target on audit_log (target_id);


-- Purge: admins only (same as before otherwise).
create or replace function purge_payment_data(p_confirm text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_counts jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not exists (select 1 from app_admins where user_id = auth.uid()) then
    raise exception 'only app admins can purge payment data';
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
  delete from term_baselines where true;
  alter table pay_run_lines enable trigger append_only;
  alter table class_list_rows enable trigger append_only;

  insert into audit_log (action, detail) values ('payment_data_purged', v_counts);
  return v_counts;
end $$;

revoke execute on function term_dashboard from public, anon;
grant execute on function term_dashboard to authenticated;
