-- Activity: the whole audit log for staff, newest first, with who did it (display name, else email; blank = a server
-- job such as the nightly Brightspace sync). Users otherwise only see their own audit rows. Paged: pass the smallest id
-- already shown as p_before to get the next page.

create function activity(p_before bigint default null, p_limit int default 100)
returns table (id bigint, at timestamptz, action text, detail jsonb, by_name text)
language sql stable security definer set search_path = public as $$
  select a.id, a.at, a.action, a.detail, coalesce(nullif(u.raw_user_meta_data->>'display_name', ''), u.email)
    from audit_log a
    left join auth.users u on u.id = a.actor
   where auth.uid() is not null
     and (p_before is null or a.id < p_before)
   order by a.id desc
   limit least(greatest(p_limit, 1), 500)
$$;

revoke execute on function activity from public, anon;
grant execute on function activity to authenticated;
