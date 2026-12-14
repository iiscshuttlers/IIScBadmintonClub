-- Rollback for 20261215180000_club_features_dec15.sql.
-- Data in the new tables and columns is dropped with them (volunteer offers,
-- calendar tokens, rota courts/notes, alert stamps, Club Night flags).
BEGIN;

-- Schedules
DO $cron$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('court-soon-alerts', 'follow-digest-morning');
END
$cron$;

-- 8. Recap notice
DROP TRIGGER IF EXISTS trg_notify_tournament_recap ON public.tournaments;
DROP FUNCTION IF EXISTS public.notify_tournament_recap();

-- 7. Umpire sign-up
DROP TRIGGER IF EXISTS trg_notify_official_volunteer ON public.tournament_official_volunteers;
DROP FUNCTION IF EXISTS public.notify_official_volunteer();
DROP TABLE IF EXISTS public.tournament_official_volunteers;

-- 6. Umpire rota (can_umpire_match back to its 14 Dec body)
DROP TRIGGER IF EXISTS trg_notify_umpire_assignment ON public.umpire_assignments;
DROP FUNCTION IF EXISTS public.notify_umpire_assignment();
DROP POLICY IF EXISTS "Organisers manage their tournament umpire rota" ON public.umpire_assignments;
DROP INDEX IF EXISTS public.umpire_assignments_tournament_idx;
DROP INDEX IF EXISTS public.umpire_assignments_user_idx;
ALTER TABLE public.umpire_assignments
  DROP COLUMN IF EXISTS note,
  DROP COLUMN IF EXISTS court,
  DROP COLUMN IF EXISTS tournament_id;

CREATE OR REPLACE FUNCTION public.can_umpire_match(p_match_id uuid, p_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(
    EXISTS (
      SELECT 1 FROM public.players
      WHERE id = p_uid AND role IN ('admin', 'master_admin', 'umpire')
    )
    OR EXISTS (
      SELECT 1 FROM public.tournament_matches
      WHERE id = p_match_id AND umpired_by = p_uid
    )
    OR EXISTS (
      SELECT 1 FROM public.umpire_assignments assignment
      WHERE assignment.user_id = p_uid
        AND (
          assignment.tournament_match_id = p_match_id
          OR (
            assignment.start_time IS NOT NULL
            AND assignment.end_time IS NOT NULL
            AND now() BETWEEN assignment.start_time AND assignment.end_time
          )
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.tournament_matches match
      JOIN public.tournament_officials official
        ON official.tournament_id = match.tournament_id
      WHERE match.id = p_match_id
        AND official.user_id = p_uid
        AND official.role IN ('UMPIRE', 'REFEREE', 'ORGANIZER')
    )
    OR EXISTS (
      SELECT 1
      FROM public.tournament_matches match
      JOIN public.tournaments t ON t.id = match.tournament_id
      WHERE match.id = p_match_id
        AND t.created_by = p_uid
    ),
    false
  );
$function$;

-- 5. Calendar feed tokens
DROP FUNCTION IF EXISTS public.my_calendar_token(boolean);
DROP TABLE IF EXISTS public.calendar_feed_tokens;

-- 4. Follower summary
DROP FUNCTION IF EXISTS public.send_follow_digest();

-- 3. Head-to-the-court alert
DROP TRIGGER IF EXISTS tournament_matches_reset_court_soon ON public.tournament_matches;
DROP FUNCTION IF EXISTS public.reset_court_soon_alert();
DROP FUNCTION IF EXISTS public.notify_court_soon();
ALTER TABLE public.tournament_matches DROP COLUMN IF EXISTS court_soon_alerted_at;
DROP FUNCTION IF EXISTS public.court_spoken_label(text);

-- 2. Season race
DROP FUNCTION IF EXISTS public.season_standings(integer);

-- 1. Club Night
ALTER TABLE public.tournaments DROP COLUMN IF EXISTS club_night;

COMMIT;
