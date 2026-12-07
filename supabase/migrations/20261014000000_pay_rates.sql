-- Per-student pay rates, shared by everyone: one for faculty courses, one for vocational. Edited in Settings; every change is logged.
-- Faculty starts at $89.99 (from the payroll memo); vocational is unset until someone enters it.

create table pay_rates (
  kind text primary key check (kind in ('faculty', 'vocational')),
  amount numeric(10, 2) check (amount >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users
);
insert into pay_rates (kind, amount) values ('faculty', 89.99), ('vocational', null);

alter table pay_rates enable row level security;
create policy "signed in can read" on pay_rates for select to authenticated using (true);
grant select on pay_rates to authenticated, service_role;

create function set_pay_rate(p_kind text, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old numeric;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'rate must be zero or more';
  end if;
  select amount into v_old from pay_rates where kind = p_kind;
  if not found then
    raise exception 'unknown rate %', p_kind;
  end if;
  update pay_rates set amount = round(p_amount, 2), updated_at = now(), updated_by = auth.uid() where kind = p_kind;
  insert into audit_log (action, detail)
  values ('pay_rate_changed', jsonb_build_object('kind', p_kind, 'from', v_old, 'to', round(p_amount, 2)));
end $$;

revoke execute on function set_pay_rate from public, anon;
grant execute on function set_pay_rate to authenticated;
