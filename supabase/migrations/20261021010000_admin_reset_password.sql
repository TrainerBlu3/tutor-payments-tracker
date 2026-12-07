-- Admins (app_admins) can set a new password for a staff account from Settings, since username accounts have no inbox
-- for a reset email. p_login is the stored login (a username becomes name@staff.invalid in the app). Logged, without
-- the password.

create function admin_reset_password(p_login text, p_password text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from app_admins where user_id = auth.uid()) then
    raise exception 'only app admins can reset passwords';
  end if;
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'use at least 8 characters';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
   where lower(email) = lower(trim(p_login))
  returning id into v_id;
  if v_id is null then
    return false;
  end if;
  insert into audit_log (action, target_id, detail) values ('password_reset_by_admin', v_id, jsonb_build_object('login', lower(trim(p_login))));
  return true;
end $$;

revoke execute on function admin_reset_password from public, anon;
grant execute on function admin_reset_password to authenticated;
