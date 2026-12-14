-- Edge function hardening (scheduled-function auth + cooldowns).
--
-- 1. edge_function_cooldowns + claim_edge_cooldown(): an atomic per-key
--    cooldown for edge functions (service role only). Used by match-notifier
--    (manual reminder: once per match per 10 min), push-live-score (live score
--    and result: each once per match per 2 min), notify-find-lost (once per
--    post) and notify-social (buddy request: once per pair per day).
-- 2. Every pg_cron job that invokes an edge function now also sends header
--    x-cron-secret, read at run time from Vault secret 'cron_secret'. The
--    functions accept a scheduled run only with that header (equal to their
--    CRON_SECRET secret) or a service-role bearer. Schedules, URLs, bodies and
--    the anon bearer (the gateway's JWT check) are unchanged from the original
--    migrations. No secret is stored here: until the Vault secret exists the
--    header is empty, and until CRON_SECRET is set the functions still accept
--    every call (logging a warning), so the order of rollout steps can't break
--    the jobs. Rollout:
--      a. apply this migration;
--      b. deploy the functions;
--      c. SELECT vault.create_secret('<random value>', 'cron_secret');
--      d. npx supabase secrets set CRON_SECRET=<same value>
--    (c before d; after d an unauthenticated call gets 401.)
--    match-notifier's job ('invoke-match-notifier') was removed in
--    20260817192216 and verify-db-backups never had one: neither is added.
--
-- Rollback: supabase/rollbacks/20261214130000_edge_function_hardening.rollback.sql

-- ── 1. Cooldowns ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.edge_function_cooldowns (
  key     text PRIMARY KEY,
  last_at timestamptz NOT NULL DEFAULT now()
);

-- Service role only: RLS on, no policies, no grants to app roles.
ALTER TABLE public.edge_function_cooldowns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.edge_function_cooldowns FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.edge_function_cooldowns TO service_role;

-- True (and the key is stamped now) when the key was never used or its last
-- use is at least p_seconds old; false while it is still cooling down. One
-- statement, so two concurrent callers can't both get true.
CREATE OR REPLACE FUNCTION public.claim_edge_cooldown(p_key text, p_seconds integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_claimed boolean;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0 OR length(p_key) > 200 THEN
    RAISE EXCEPTION 'invalid cooldown key';
  END IF;
  INSERT INTO public.edge_function_cooldowns AS c (key, last_at)
  VALUES (p_key, now())
  ON CONFLICT (key) DO UPDATE
    SET last_at = now()
    WHERE c.last_at <= now() - make_interval(secs => GREATEST(p_seconds, 0))
  RETURNING true INTO v_claimed;
  RETURN COALESCE(v_claimed, false);
END;
$fn$;

REVOKE ALL ON FUNCTION public.claim_edge_cooldown(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_edge_cooldown(text, integer) TO service_role;

-- Housekeeping: no cooldown here is longer than a day except notify-find-lost's
-- once-per-post key, and that function only notifies posts under a day old.
DO $$
BEGIN
  PERFORM cron.unschedule('purge-edge-function-cooldowns');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'purge-edge-function-cooldowns',
  '40 3 * * *',
  $$ DELETE FROM public.edge_function_cooldowns WHERE last_at < now() - interval '30 days'; $$
);

-- ── 2. Scheduled edge functions send x-cron-secret ──────────────────────────
-- batch-notifications: schedule and URL as in 20260817192739_batch_notifications_cron.sql
DO $$
BEGIN
  PERFORM cron.unschedule('invoke-batch-notifications');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'invoke-batch-notifications',
  '*/15 * * * *',
  $$
    select net.http_post(
        url:='https://htejmhsqqlfedlajqqyv.supabase.co/functions/v1/batch-notifications',
        headers:=jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0ZWptaHNxcWxmZWRsYWpxcXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMzNTc1NjAsImV4cCI6MjA5ODkzMzU2MH0.2HhspVm0_ncPvEsv7-qET_6SYtjTP1s6nUbwuy30FRk',
          'x-cron-secret', coalesce((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1), '')
        ),
        body:='{"type": "cron"}'::jsonb
    ) as request_id;
  $$
);

-- send-match-reminders: schedule and URL as in 20260913100001_match_reminders_cron.sql
DO $$
BEGIN
  PERFORM cron.unschedule('invoke-match-reminders');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'invoke-match-reminders',
  '*/5 * * * *',
  $$
    select net.http_post(
        url:='https://htejmhsqqlfedlajqqyv.supabase.co/functions/v1/send-match-reminders',
        headers:=jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0ZWptaHNxcWxmZWRsYWpxcXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMzNTc1NjAsImV4cCI6MjA5ODkzMzU2MH0.2HhspVm0_ncPvEsv7-qET_6SYtjTP1s6nUbwuy30FRk',
          'x-cron-secret', coalesce((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1), '')
        ),
        body:='{"type": "cron"}'::jsonb
    ) as request_id;
  $$
);

-- dispatch-scheduled-notifications: schedule and URL as in 20261011000300_dispatch_scheduled_notifications_cron.sql
DO $$
BEGIN
  PERFORM cron.unschedule('invoke-dispatch-scheduled-notifications');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'invoke-dispatch-scheduled-notifications',
  '*/2 * * * *',
  $$
    select net.http_post(
        url:='https://htejmhsqqlfedlajqqyv.supabase.co/functions/v1/dispatch-scheduled-notifications',
        headers:=jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0ZWptaHNxcWxmZWRsYWpxcXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMzNTc1NjAsImV4cCI6MjA5ODkzMzU2MH0.2HhspVm0_ncPvEsv7-qET_6SYtjTP1s6nUbwuy30FRk',
          'x-cron-secret', coalesce((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1), '')
        ),
        body:='{"type": "cron"}'::jsonb
    ) as request_id;
  $$
);

-- notify-up-next: schedule and URL as in 20261015100000_court_queue_alerts.sql
DO $$
BEGIN
  PERFORM cron.unschedule('invoke-notify-up-next');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'invoke-notify-up-next',
  '* * * * *',
  $$
    select net.http_post(
        url:='https://htejmhsqqlfedlajqqyv.supabase.co/functions/v1/notify-up-next',
        headers:=jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0ZWptaHNxcWxmZWRsYWpxcXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMzNTc1NjAsImV4cCI6MjA5ODkzMzU2MH0.2HhspVm0_ncPvEsv7-qET_6SYtjTP1s6nUbwuy30FRk',
          'x-cron-secret', coalesce((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1), '')
        ),
        body:='{"type": "cron"}'::jsonb
    ) as request_id;
  $$
);

-- lineup-deadline-reminders: schedule and URL as in 20261015120000_lineup_deadline_reminders.sql
DO $$
BEGIN
  PERFORM cron.unschedule('invoke-lineup-deadline-reminders');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'invoke-lineup-deadline-reminders',
  '*/5 * * * *',
  $$
    select net.http_post(
        url:='https://htejmhsqqlfedlajqqyv.supabase.co/functions/v1/lineup-deadline-reminders',
        headers:=jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0ZWptaHNxcWxmZWRsYWpxcXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMzNTc1NjAsImV4cCI6MjA5ODkzMzU2MH0.2HhspVm0_ncPvEsv7-qET_6SYtjTP1s6nUbwuy30FRk',
          'x-cron-secret', coalesce((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1), '')
        ),
        body:='{"type": "cron"}'::jsonb
    ) as request_id;
  $$
);

-- sync-youtube-videos: schedule and URL as in 20261121100000_youtube_video_sync.sql
DO $$
BEGIN
  PERFORM cron.unschedule('invoke-sync-youtube-videos');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'invoke-sync-youtube-videos',
  '17 * * * *',
  $$
    select net.http_post(
        url:='https://htejmhsqqlfedlajqqyv.supabase.co/functions/v1/sync-youtube-videos',
        headers:=jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0ZWptaHNxcWxmZWRsYWpxcXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMzNTc1NjAsImV4cCI6MjA5ODkzMzU2MH0.2HhspVm0_ncPvEsv7-qET_6SYtjTP1s6nUbwuy30FRk',
          'x-cron-secret', coalesce((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1), '')
        ),
        body:='{"type": "cron"}'::jsonb
    ) as request_id;
  $$
);
