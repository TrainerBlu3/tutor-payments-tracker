-- Remove a tutor's saved email address (Courses → Tutor emails). Adding and changing go through import_instructor_emails.
create function remove_instructor_email(p_name_key text) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from instructor_emails where name_key = lower(trim(p_name_key)) returning name into v_name;
  if v_name is null then
    return 0;
  end if;
  insert into audit_log (action, detail) values ('instructor_email_removed', jsonb_build_object('name', v_name));
  return 1;
end $$;

revoke execute on function remove_instructor_email from public, anon;
grant execute on function remove_instructor_email to authenticated;
