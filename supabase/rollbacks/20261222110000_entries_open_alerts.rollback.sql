-- Rollback for 20261222110000_entries_open_alerts.sql. Drops the cron job and
-- every "tell me when entries open" subscription (alerts already sent stay in
-- people's notifications).
-- Then: npx supabase migration repair --status reverted 20261222110000 --remote --yes
BEGIN;
DO $cron$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'entries-open-alerts';
END
$cron$;
DROP FUNCTION IF EXISTS public.notify_entries_open();
DROP FUNCTION IF EXISTS public.set_entry_open_alert(uuid, boolean);
DROP FUNCTION IF EXISTS public.entry_open_alert_state(uuid);
DROP FUNCTION IF EXISTS public.entry_alert_has_entry(uuid, uuid);
DROP FUNCTION IF EXISTS public.entry_alert_time_label(timestamptz);
DROP FUNCTION IF EXISTS public.tournament_entries_window(uuid);
DROP TABLE IF EXISTS public.tournament_entry_alerts;
COMMIT;
