-- Rollback for 20261222170000_court_problem_reports.sql.
-- Drops the reports and their functions and storage policies. The bucket
-- "court-reports" is left in place: Supabase refuses SQL deletes on storage
-- tables, so empty and delete it in the dashboard (Storage) if wanted.
-- Bell entries already sent (type 'court_report') stay in notifications.
-- Then: npx supabase migration repair --status reverted 20261222170000 --remote --yes
BEGIN;
DROP FUNCTION IF EXISTS public.list_court_problem_reports(boolean);
DROP FUNCTION IF EXISTS public.resolve_court_problem_report(uuid, boolean, text);
DROP FUNCTION IF EXISTS public.report_court_problem(uuid, integer, text, text);
DROP FUNCTION IF EXISTS public.court_report_json(public.court_problem_reports, boolean);
DROP FUNCTION IF EXISTS public.court_report_place(integer);
DROP FUNCTION IF EXISTS public.court_report_admin_ids();
DROP FUNCTION IF EXISTS public.court_report_notify(uuid, text, text, text, boolean);
DROP POLICY IF EXISTS "court_reports_photo_upload_own" ON storage.objects;
DROP POLICY IF EXISTS "court_reports_photo_member_read" ON storage.objects;
DROP POLICY IF EXISTS "court_reports_photo_read_own_or_admin" ON storage.objects;
DROP POLICY IF EXISTS "court_reports_photo_delete_own_or_admin" ON storage.objects;
DROP FUNCTION IF EXISTS public.court_report_upload_allowed();
DROP TABLE IF EXISTS public.court_problem_reports;
COMMIT;
