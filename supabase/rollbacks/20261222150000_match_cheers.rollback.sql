-- Rollback for 20261222150000_match_cheers.sql. Cheer counts are lost.
-- Then: npx supabase migration repair --status reverted 20261222150000 --remote --yes
BEGIN;

DROP FUNCTION IF EXISTS public.cheer_tournament_match(uuid, integer, text);

-- Dropping the table also takes it out of the supabase_realtime publication.
DROP TABLE IF EXISTS public.tournament_match_cheer_users;
DROP TABLE IF EXISTS public.tournament_match_cheers;

ALTER TABLE public.tournaments DROP COLUMN IF EXISTS cheers_enabled;

COMMIT;
