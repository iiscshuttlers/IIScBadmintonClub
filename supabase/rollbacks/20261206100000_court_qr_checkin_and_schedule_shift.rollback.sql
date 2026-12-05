-- Rollback for 20261206100000_court_qr_checkin_and_schedule_shift.sql.
-- Then: npx supabase migration repair --status reverted 20261206100000 --remote --yes
BEGIN;
DROP FUNCTION IF EXISTS public.shift_tournament_schedule(uuid, integer, text);
DROP FUNCTION IF EXISTS public.tournament_court_checkin(uuid, uuid, text);
ALTER TABLE public.tournament_checkins
  DROP COLUMN IF EXISTS at_court_since,
  DROP COLUMN IF EXISTS at_court;
COMMIT;
