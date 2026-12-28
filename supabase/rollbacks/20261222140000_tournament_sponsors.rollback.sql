-- Rollback for 20261222140000_tournament_sponsors.sql.
-- Drops the sponsors table and the logo policies. Logo files stay in the
-- tournament_sponsors bucket (Storage refuses SQL deletes of objects); empty
-- and delete the bucket from the dashboard if it should go too.
-- Then: npx supabase migration repair --status reverted 20261222140000 --remote --yes
BEGIN;

DROP POLICY IF EXISTS "Tournament sponsor logos manager read" ON storage.objects;
DROP POLICY IF EXISTS "Tournament sponsor logos manager insert" ON storage.objects;
DROP POLICY IF EXISTS "Tournament sponsor logos manager update" ON storage.objects;
DROP POLICY IF EXISTS "Tournament sponsor logos manager delete" ON storage.objects;
DROP FUNCTION IF EXISTS public.sponsor_logo_tournament_id(text);

DROP TABLE IF EXISTS public.tournament_sponsors;
DROP FUNCTION IF EXISTS public.touch_tournament_sponsor();

COMMIT;
