-- Rollback for 20261215110000_match_score_reports.sql. Scores already corrected stay corrected.
-- Then: npx supabase migration repair --status reverted 20261215110000 --remote --yes
BEGIN;
DROP FUNCTION IF EXISTS public.list_open_score_reports(uuid);
DROP FUNCTION IF EXISTS public.get_match_score_reports(uuid);
DROP FUNCTION IF EXISTS public.resolve_match_score_report(uuid, boolean, text);
DROP FUNCTION IF EXISTS public.report_match_score(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.score_report_json(public.match_score_reports);
DROP TABLE IF EXISTS public.match_score_reports;
COMMIT;
