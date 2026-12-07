-- Usernames: each account can have one (unique, lower-case), shown instead of a display name and usable to sign in
-- alongside the email. Accounts without a real email use a stand-in login (name@staff.invalid) and can link one later;
-- the username keeps working either way because it points at the account, not the address.

create table usernames (
  user_id uuid primary key references auth.users on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,30}$'),
  set_at timestamptz not null default now()
);
alter table usernames enable row level security;
create policy "staff read" on usernames for select to authenticated using (true);
grant select on usernames to authenticated;

-- Choose or change your own username. Refused if someone else has it.
create function set_username(p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v text := lower(trim(p_username));
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if v !~ '^[a-z0-9._-]{3,30}$' then
    raise exception 'usernames are 3 to 30 letters, numbers, dots, dashes or underscores';
  end if;
  if exists (select 1 from usernames where username = v and user_id <> auth.uid())
     or exists (select 1 from auth.users where lower(email) = v || '@staff.invalid' and id <> auth.uid()) then
    raise exception 'that username is taken';
  end if;
  insert into usernames (user_id, username) values (auth.uid(), v)
  on conflict (user_id) do update set username = excluded.username, set_at = now();
  insert into audit_log (action, detail) values ('username_set', jsonb_build_object('username', v));
  return v;
end $$;

-- For the sign-in page (not signed in yet): the login behind a username, or null. Reveals only that login, which
-- still needs the password.
create function login_email(p_username text) returns text
language sql stable security definer set search_path = public as $$
  select u.email from usernames n join auth.users u on u.id = n.user_id where n.username = lower(trim(p_username))
$$;

-- Who did it: username first, then display name, then email.
create or replace function activity(p_before bigint default null, p_limit int default 100)
returns table (id bigint, at timestamptz, action text, detail jsonb, by_name text)
language sql stable security definer set search_path = public as $$
  select a.id, a.at, a.action, a.detail,
         coalesce(n.username, nullif(u.raw_user_meta_data->>'display_name', ''), u.email)
    from audit_log a
    left join auth.users u on u.id = a.actor
    left join usernames n on n.user_id = a.actor
   where auth.uid() is not null
     and (p_before is null or a.id < p_before)
   order by a.id desc
   limit least(greatest(p_limit, 1), 500)
$$;

create or replace function payment_trail(p_term text) returns table (run_id uuid, instructor text, paid boolean, at timestamptz, by_name text)
language sql stable security definer set search_path = public as $$
  select a.target_id, a.detail->>'instructor', a.action = 'instructor_marked_paid', a.at,
         coalesce(n.username, nullif(u.raw_user_meta_data->>'display_name', ''), u.email)
    from audit_log a
    join pay_runs r on r.id = a.target_id and r.term = p_term
    left join auth.users u on u.id = a.actor
    left join usernames n on n.user_id = a.actor
   where a.action in ('instructor_marked_paid', 'instructor_marked_unpaid')
     and auth.uid() is not null
   order by a.at
$$;

revoke execute on function set_username from public, anon;
grant execute on function set_username to authenticated;
revoke execute on function login_email from public;
grant execute on function login_email to anon, authenticated;
