-- Pay periods are 14 days counted from the term's base list day. If the office wants them to line up with Payroll's
-- calendar instead, a start date can be set per term (shared by everyone); clearing it goes back to the base list day.

create table pay_period_starts (
  term text primary key,
  start_date date not null,
  set_at timestamptz not null default now(),
  set_by uuid default auth.uid() references auth.users
);
alter table pay_period_starts enable row level security;
create policy "staff read" on pay_period_starts for select to authenticated using (true);
grant select on pay_period_starts to authenticated;

create function set_pay_period_start(p_term text, p_date date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_date is null then
    delete from pay_period_starts where term = p_term;
  else
    insert into pay_period_starts (term, start_date) values (p_term, p_date)
    on conflict (term) do update set start_date = excluded.start_date, set_at = now(), set_by = auth.uid();
  end if;
  insert into audit_log (action, detail) values ('pay_period_start_set', jsonb_build_object('term', p_term, 'start', p_date));
end $$;

revoke execute on function set_pay_period_start from public, anon;
grant execute on function set_pay_period_start to authenticated;
