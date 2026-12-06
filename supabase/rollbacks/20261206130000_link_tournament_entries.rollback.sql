-- Rollback for 20261206130000_link_tournament_entries.sql. Links already made stay.
-- Then: npx supabase migration repair --status reverted 20261206130000 --remote --yes
BEGIN;
DROP FUNCTION IF EXISTS public.reject_tournament_entry_claim(uuid);
DROP FUNCTION IF EXISTS public.claim_tournament_entry(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.link_tournament_entry(uuid, uuid, uuid, uuid);
DROP TABLE IF EXISTS public.tournament_entry_claims;
COMMIT;
