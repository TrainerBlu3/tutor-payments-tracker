-- Nightly sync: pg_cron calls sync-next every 2 minutes from 1am to 5am Pacific; each call
-- snapshots one tracked course not yet synced today (UTC), so 30 courses take about an hour.
-- Once per project, before this runs: select vault.create_secret('https://<ref>.supabase.co', 'project_url');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Shared secret between the cron job and sync-next. Generated here, so no person ever sees it.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'sync_cron_secret');

-- sync-next (service role) checks the header the cron job sends.
create function is_sync_cron_secret(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'sync_cron_secret' and decrypted_secret = p)
$$;

revoke execute on function is_sync_cron_secret from public, anon, authenticated;
grant execute on function is_sync_cron_secret to service_role;

-- Next course with no snapshot yet today, by the Pacific calendar: an evening Refresh now
-- (already "tomorrow" in UTC) must not make the next night's sync skip the course.
create function next_course_to_sync() returns setof tracked_courses
language sql stable as $$
  select * from tracked_courses
   where last_synced_at is null
      or (last_synced_at at time zone 'America/Vancouver')::date < (now() at time zone 'America/Vancouver')::date
   order by last_synced_at nulls first
   limit 1
$$;

revoke execute on function next_course_to_sync from public, anon, authenticated;
grant execute on function next_course_to_sync to service_role;

-- 08:00-11:58 UTC = 1:00-4:58am PDT (midnight-4am PST).
select cron.schedule('sync-next', '*/2 8-11 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/sync-next',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sync_cron_secret')),
    body := '{}'::jsonb)
$$);
