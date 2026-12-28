-- Rollback for 20261222180000_app_installs.sql. Drops the install records.
-- Clients already shipped keep calling record_app_install; they treat the
-- missing function (PGRST202) as "feature off" and stay silent.
-- Then: npx supabase migration repair --status reverted 20261222180000 --remote --yes
BEGIN;
DROP FUNCTION IF EXISTS public.app_install_summary(integer, integer);
DROP FUNCTION IF EXISTS public.record_app_install(uuid, text, text, integer, uuid);
DROP TABLE IF EXISTS public.app_installs;
COMMIT;
