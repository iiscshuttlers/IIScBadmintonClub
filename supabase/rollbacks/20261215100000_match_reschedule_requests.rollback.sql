-- Rollback for 20261215100000_match_reschedule_requests.sql. Matches already moved stay moved.
-- Roll back 20261215110000_match_score_reports first (it uses these helpers).
-- Then: npx supabase migration repair --status reverted 20261215100000 --remote --yes
BEGIN;
DROP TRIGGER IF EXISTS trg_expire_match_reschedule_requests ON public.tournament_matches;
DROP FUNCTION IF EXISTS public.expire_match_reschedule_requests();
DROP FUNCTION IF EXISTS public.list_open_match_reschedules(uuid);
DROP FUNCTION IF EXISTS public.get_match_reschedule(uuid);
DROP FUNCTION IF EXISTS public.reschedule_request_json(public.match_reschedule_requests);
DROP FUNCTION IF EXISTS public.cancel_match_reschedule(uuid);
DROP FUNCTION IF EXISTS public.decide_match_reschedule(uuid, boolean, text, text);
DROP FUNCTION IF EXISTS public.respond_match_reschedule(uuid, uuid, boolean, text);
DROP FUNCTION IF EXISTS public.request_match_reschedule(uuid, uuid, timestamptz, text);
DROP FUNCTION IF EXISTS public.reschedule_match_label(public.tournament_matches);
DROP FUNCTION IF EXISTS public.can_decide_match_reschedule(uuid);
DROP FUNCTION IF EXISTS public.reschedule_officials(uuid);
DROP FUNCTION IF EXISTS public.reschedule_notify(uuid, text, text, text, boolean);
DROP FUNCTION IF EXISTS public.reschedule_time_label(timestamptz);
DROP TABLE IF EXISTS public.match_reschedule_responses;
DROP TABLE IF EXISTS public.match_reschedule_requests;
COMMIT;
