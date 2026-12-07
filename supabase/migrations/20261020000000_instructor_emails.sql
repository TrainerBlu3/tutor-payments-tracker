-- Instructor email addresses, for emailing payment statements. One row per instructor (not per term), keyed by a
-- normalized "last, first" name so "ASPEN, DAVID" (payroll memo) and "David Aspen" (the office's list) match.
-- The app computes the key (src/imports/parseTutorEmails.ts); the database just stores it.

create table instructor_emails (
  name_key text primary key,
  name text not null,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  set_at timestamptz not null default now(),
  set_by uuid default auth.uid() references auth.users
);
alter table instructor_emails enable row level security;
create policy "staff read" on instructor_emails for select to authenticated using (true);
grant select on instructor_emails to authenticated;

-- Add or update addresses (a whole list, or one edited by hand). Returns how many were saved; logged.
create function import_instructor_emails(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_saved int;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into instructor_emails (name_key, name, email, set_by)
  select distinct on (lower(trim(r.name_key))) lower(trim(r.name_key)), trim(r.name), lower(trim(r.email)), auth.uid()
    from jsonb_to_recordset(p_rows) as r(name_key text, name text, email text)
   where coalesce(trim(r.name_key), '') <> '' and coalesce(trim(r.email), '') <> ''
  on conflict (name_key) do update set name = excluded.name, email = excluded.email, set_at = now(), set_by = auth.uid();
  get diagnostics v_saved = row_count;
  insert into audit_log (action, detail) values ('instructor_emails_imported', jsonb_build_object('saved', v_saved));
  return v_saved;
end $$;

revoke execute on function import_instructor_emails from public, anon;
grant execute on function import_instructor_emails to authenticated;
