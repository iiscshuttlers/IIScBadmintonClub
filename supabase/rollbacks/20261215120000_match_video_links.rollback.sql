-- Rollback for 20261215120000_match_video_links.sql. Links already set stay on the matches.
-- Then: npx supabase migration repair --status reverted 20261215120000 --remote --yes
BEGIN;
DROP FUNCTION IF EXISTS public.set_match_video(uuid, text);
COMMIT;
