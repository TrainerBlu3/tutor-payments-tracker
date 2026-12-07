-- LOCAL DEV ONLY (supabase start / supabase db reset). Never run on the live project.
-- One admin login for the local sandbox:  username "dev" (or dev@example.test), password "devpassword".
do $$
declare uid uuid := '00000000-0000-0000-0000-00000000d001';
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', 'dev@example.test',
    crypt('devpassword', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"display_name":"Dev"}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', 'dev@example.test'),
    'email', now(), now(), now());
  insert into app_admins (user_id) values (uid);
  insert into usernames (user_id, username) values (uid, 'dev');
end $$;
