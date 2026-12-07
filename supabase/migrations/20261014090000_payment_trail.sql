-- Paper trail for instructor payments: every time someone marked an instructor paid or unpaid in a term's payments,
-- with when and by whom (display name, else email). Read from the audit log, which users otherwise only see for themselves.

create function payment_trail(p_term text) returns table (run_id uuid, instructor text, paid boolean, at timestamptz, by_name text)
language sql stable security definer set search_path = public as $$
  select a.target_id, a.detail->>'instructor', a.action = 'instructor_marked_paid', a.at,
         coalesce(nullif(u.raw_user_meta_data->>'display_name', ''), u.email)
    from audit_log a
    join pay_runs r on r.id = a.target_id and r.term = p_term
    left join auth.users u on u.id = a.actor
   where a.action in ('instructor_marked_paid', 'instructor_marked_unpaid')
     and auth.uid() is not null
   order by a.at
$$;

revoke execute on function payment_trail from public, anon;
grant execute on function payment_trail to authenticated;
