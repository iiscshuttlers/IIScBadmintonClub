-- Club features, second batch of 15 Dec 2026.
--
-- 1. tournaments.club_night: a 10-minute "Club Night" tournament (entries from
--    who joins at the venue, draw made on the spot).
-- 2. season_standings(year): the season race. 5 points per event entered,
--    10 per win (byes excluded, walkovers count like W/L does), +25 for a title,
--    +10 for a runner-up. Individual events only; drafts/deleted never count
--    (SECURITY INVOKER: RLS hides them).
-- 3. "Head to the court" alert: notify_court_soon() every 5 minutes pushes
--    the players of a match with at most 2 matches ahead of it on its court,
--    once (tournament_matches.court_soon_alerted_at). Time-based, no location.
-- 4. Morning summary for followers: send_follow_digest() at 07:30 IST sends
--    one push listing today's matches of the players someone follows.
-- 5. Calendar feed tokens: calendar_feed_tokens + my_calendar_token(); the
--    calendar-feed edge function turns a token into an .ics feed.
-- 6. Umpire rota: umpire_assignments gets tournament_id, court and note;
--    organisers manage their tournament's rota; the official is told.
--    can_umpire_match() keeps a time-window assignment to its own tournament.
-- 7. Umpire sign-up: tournament_official_volunteers (members offer to umpire
--    or referee; organisers accept or decline). Organisers are told.
-- 8. Tournament recap notice: when a tournament is marked completed, everyone
--    who played gets "Your recap is ready" (in-app + push).
--
-- Rollback: supabase/rollbacks/20261215180000_club_features_dec15.rollback.sql
BEGIN;

-- ── 1. Club Night ──────────────────────────────────────────────────────────
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS club_night boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.tournaments.club_night IS
  'A quick evening tournament: entries come from who joins at the venue and the draw is made on the spot.';

-- ── 2. Season race ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.season_standings(p_year integer)
RETURNS TABLE (
  player_id uuid,
  full_name text,
  avatar_url text,
  points integer,
  wins integer,
  titles integer,
  finals integer,
  entries integer,
  tournaments integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH t AS (
    SELECT id
      FROM public.tournaments
     WHERE status IN ('active', 'completed', 'archived')
       AND COALESCE(format_family, '') <> 'TEAM'
       AND start_date IS NOT NULL
       AND extract(year FROM start_date)::int = p_year
  ),
  m AS (
    SELECT tm.*
      FROM public.tournament_matches tm
      JOIN t ON t.id = tm.tournament_id
     WHERE tm.tie_id IS NULL
       AND upper(COALESCE(tm.team1_label, '')) <> 'BYE'
       AND upper(COALESCE(tm.team2_label, '')) <> 'BYE'
  ),
  appear AS (
    SELECT DISTINCT p.pid AS player_id, m.tournament_id, m.category
      FROM m
      CROSS JOIN LATERAL (VALUES (m.player1_id), (m.player2_id), (m.player3_id), (m.player4_id)) AS p(pid)
     WHERE p.pid IS NOT NULL
  ),
  won AS (
    SELECT w.pid AS player_id, count(*) AS n
      FROM m
      CROSS JOIN LATERAL (VALUES
        (CASE WHEN m.winner_side = 1 THEN m.player1_id WHEN m.winner_side = 2 THEN m.player2_id END),
        (CASE WHEN m.winner_side = 1 THEN m.player3_id WHEN m.winner_side = 2 THEN m.player4_id END)
      ) AS w(pid)
     WHERE m.status IN ('completed', 'walkover') AND m.winner_side IN (1, 2) AND w.pid IS NOT NULL
     GROUP BY w.pid
  ),
  final_match AS (
    -- The last match of each event: it feeds nothing and isn't a 3rd-place match.
    SELECT DISTINCT ON (m.tournament_id, m.category) m.*
      FROM m
     WHERE m.advances_to_match IS NULL
       AND m.advances_to_match_loser IS NULL
       AND COALESCE(m.match_code, '') NOT ILIKE '%3RD%'
       AND m.status IN ('completed', 'walkover')
       AND m.winner_side IN (1, 2)
     ORDER BY m.tournament_id, m.category, m.round DESC NULLS LAST, m.match_number DESC NULLS LAST
  ),
  podium AS (
    SELECT x.pid AS player_id, sum(x.title) AS titles, sum(x.fin) AS finals
      FROM final_match f
      CROSS JOIN LATERAL (VALUES
        (CASE WHEN f.winner_side = 1 THEN f.player1_id ELSE f.player2_id END, 1, 1),
        (CASE WHEN f.winner_side = 1 THEN f.player3_id ELSE f.player4_id END, 1, 1),
        (CASE WHEN f.winner_side = 1 THEN f.player2_id ELSE f.player1_id END, 0, 1),
        (CASE WHEN f.winner_side = 1 THEN f.player4_id ELSE f.player3_id END, 0, 1)
      ) AS x(pid, title, fin)
     WHERE x.pid IS NOT NULL
     GROUP BY x.pid
  ),
  agg AS (
    SELECT a.player_id, count(*) AS entries, count(DISTINCT a.tournament_id) AS tournaments
      FROM appear a
     GROUP BY a.player_id
  )
  SELECT agg.player_id,
         pl.full_name,
         pl.avatar_url,
         (5 * agg.entries
          + 10 * COALESCE(won.n, 0)
          + 25 * COALESCE(podium.titles, 0)
          + 10 * (COALESCE(podium.finals, 0) - COALESCE(podium.titles, 0)))::int AS points,
         COALESCE(won.n, 0)::int AS wins,
         COALESCE(podium.titles, 0)::int AS titles,
         COALESCE(podium.finals, 0)::int AS finals,
         agg.entries::int AS entries,
         agg.tournaments::int AS tournaments
    FROM agg
    JOIN public.players pl ON pl.id = agg.player_id
    LEFT JOIN won ON won.player_id = agg.player_id
    LEFT JOIN podium ON podium.player_id = agg.player_id
   WHERE pl.deleted_at IS NULL
   ORDER BY points DESC, titles DESC, wins DESC, pl.full_name;
$$;
GRANT EXECUTE ON FUNCTION public.season_standings(integer) TO anon, authenticated, service_role;

-- ── Shared: a court as people say it ("Court 2", or the court's own name) ──
CREATE OR REPLACE FUNCTION public.court_spoken_label(p_court text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = 'public', 'pg_temp'
AS $$
  SELECT CASE
    WHEN public.court_key(p_court) IS NULL THEN NULL
    WHEN public.court_key(p_court) ~ '^\d+$' THEN 'Court ' || public.court_key(p_court)
    ELSE public.court_key(p_court)
  END;
$$;

-- ── 3. "Head to the court" alert ───────────────────────────────────────────
ALTER TABLE public.tournament_matches ADD COLUMN IF NOT EXISTS court_soon_alerted_at timestamptz;

CREATE OR REPLACE FUNCTION public.notify_court_soon()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_day_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'Asia/Kolkata';
  r record;
  v_court text;
  v_title text;
  v_body text;
  v_link text;
  v_pid uuid;
  v_alerted integer := 0;
BEGIN
  FOR r IN
    SELECT m.*,
           (SELECT count(*)
              FROM public.tournament_matches a
             WHERE a.tournament_id = m.tournament_id
               AND a.id <> m.id
               AND public.court_key(a.court_number) = public.court_key(m.court_number)
               AND a.status IN ('scheduled', 'pending', 'in_progress')
               AND a.scheduled_at IS NOT NULL
               AND a.scheduled_at < m.scheduled_at) AS ahead
      FROM public.tournament_matches m
      JOIN public.tournaments t ON t.id = m.tournament_id AND t.status = 'active'
     WHERE m.status = 'scheduled'
       AND m.court_soon_alerted_at IS NULL
       AND m.scheduled_at >= v_day_start
       AND m.scheduled_at < now() + interval '3 hours'
       AND public.court_key(m.court_number) IS NOT NULL
       AND m.team1_label IS NOT NULL AND m.team2_label IS NOT NULL
       AND upper(m.team1_label) <> 'BYE' AND upper(m.team2_label) <> 'BYE'
       -- Only once play is running on that court today.
       AND EXISTS (
         SELECT 1 FROM public.tournament_matches s
          WHERE s.tournament_id = m.tournament_id
            AND public.court_key(s.court_number) = public.court_key(m.court_number)
            AND s.started_at >= v_day_start)
  LOOP
    CONTINUE WHEN r.ahead > 2;
    v_court := public.court_spoken_label(r.court_number);
    v_title := CASE WHEN r.ahead = 0 THEN 'You''re next on ' || v_court ELSE 'Head to ' || v_court END;
    v_body := public.match_display_name(r.round_name, r.match_number, r.match_code) || ': '
      || CASE WHEN r.ahead = 0 THEN 'you''re next'
              WHEN r.ahead = 1 THEN '1 match ahead of you'
              ELSE r.ahead || ' matches ahead of you' END
      || ' (planned ' || to_char(r.scheduled_at AT TIME ZONE 'Asia/Kolkata', 'FMHH12:MI AM') || ').';
    v_link := '/tournaments/' || r.tournament_id || '/matches/' || r.id;
    FOR v_pid IN
      SELECT DISTINCT p FROM unnest(ARRAY[r.player1_id, r.player2_id, r.player3_id, r.player4_id]) AS p WHERE p IS NOT NULL
    LOOP
      INSERT INTO public.notification_queue (player_id, title, body) VALUES (v_pid, v_title, v_body);
      INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
      VALUES (v_pid, v_title, v_body, 'tournament', v_link, false);
    END LOOP;
    UPDATE public.tournament_matches SET court_soon_alerted_at = now() WHERE id = r.id;
    v_alerted := v_alerted + 1;
  END LOOP;
  RETURN v_alerted;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_court_soon() FROM PUBLIC, anon, authenticated;

-- A match moved to another slot can be alerted again.
CREATE OR REPLACE FUNCTION public.reset_court_soon_alert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.court_soon_alerted_at IS NOT NULL
     AND (NEW.court_number IS DISTINCT FROM OLD.court_number OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at) THEN
    NEW.court_soon_alerted_at := NULL;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS tournament_matches_reset_court_soon ON public.tournament_matches;
CREATE TRIGGER tournament_matches_reset_court_soon
  BEFORE UPDATE OF court_number, scheduled_at ON public.tournament_matches
  FOR EACH ROW EXECUTE FUNCTION public.reset_court_soon_alert();

-- ── 4. Morning summary for followers ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.send_follow_digest()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_day_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'Asia/Kolkata';
  v_day_end timestamptz := v_day_start + interval '1 day';
  r record;
  v_title text;
  v_body text;
  v_sent integer := 0;
BEGIN
  FOR r IN
    SELECT x.user_id,
           count(*) AS n,
           (array_agg(x.line ORDER BY x.sched NULLS LAST))[1:3] AS lines,
           (array_agg(x.link ORDER BY x.sched NULLS LAST))[1] AS link
      FROM (
        SELECT DISTINCT ON (s.user_id, m.id)
               s.user_id,
               m.scheduled_at AS sched,
               p.full_name || ': ' || public.match_display_name(m.round_name, m.match_number, m.match_code)
                 || CASE WHEN m.scheduled_at IS NOT NULL
                         THEN ' around ' || to_char(m.scheduled_at AT TIME ZONE 'Asia/Kolkata', 'FMHH12:MI AM') ELSE '' END
                 || CASE WHEN public.court_spoken_label(m.court_number) IS NOT NULL
                         THEN ' on ' || public.court_spoken_label(m.court_number) ELSE '' END AS line,
               '/tournaments/' || m.tournament_id || '/matches/' || m.id AS link
          FROM public.user_player_subscriptions s
          JOIN public.players p ON p.id = s.player_id
          JOIN public.tournament_matches m
            ON s.player_id IN (m.player1_id, m.player2_id, m.player3_id, m.player4_id)
          JOIN public.tournaments t ON t.id = m.tournament_id AND t.status = 'active'
         WHERE NOT COALESCE(s.is_muted, false)
           AND s.user_id IS NOT NULL
           AND s.user_id <> s.player_id
           AND m.status IN ('scheduled', 'pending')
           AND m.scheduled_at >= v_day_start
           AND m.scheduled_at < v_day_end
           AND upper(COALESCE(m.team1_label, '')) <> 'BYE'
           AND upper(COALESCE(m.team2_label, '')) <> 'BYE'
         ORDER BY s.user_id, m.id
      ) x
     GROUP BY x.user_id
  LOOP
    v_title := CASE WHEN r.n = 1 THEN 'Today: 1 match from players you follow'
                    ELSE 'Today: ' || r.n || ' matches from players you follow' END;
    v_body := array_to_string(r.lines, E'\n') || CASE WHEN r.n > 3 THEN E'\n+' || (r.n - 3) || ' more' ELSE '' END;
    INSERT INTO public.notification_queue (player_id, title, body) VALUES (r.user_id, v_title, v_body);
    INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
    VALUES (r.user_id, v_title, v_body, 'tournament', r.link, false);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$function$;
REVOKE ALL ON FUNCTION public.send_follow_digest() FROM PUBLIC, anon, authenticated;

-- Schedules (pg_cron runs as the owner). Re-created by name so this file can run twice.
DO $cron$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('court-soon-alerts', 'follow-digest-morning');
  PERFORM cron.schedule('court-soon-alerts', '*/5 * * * *', 'SELECT public.notify_court_soon()');
  PERFORM cron.schedule('follow-digest-morning', '0 2 * * *', 'SELECT public.send_follow_digest()'); -- 07:30 IST
END
$cron$;

-- ── 5. Calendar feed tokens ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.calendar_feed_tokens (
  player_id uuid PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.calendar_feed_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.calendar_feed_tokens FROM PUBLIC, anon;
GRANT SELECT, DELETE ON TABLE public.calendar_feed_tokens TO authenticated;
GRANT ALL ON TABLE public.calendar_feed_tokens TO service_role;
DROP POLICY IF EXISTS calendar_feed_tokens_own_read ON public.calendar_feed_tokens;
CREATE POLICY calendar_feed_tokens_own_read ON public.calendar_feed_tokens
  FOR SELECT TO authenticated USING (player_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS calendar_feed_tokens_own_delete ON public.calendar_feed_tokens;
CREATE POLICY calendar_feed_tokens_own_delete ON public.calendar_feed_tokens
  FOR DELETE TO authenticated USING (player_id = (SELECT auth.uid()));

-- The signed-in member's feed token, made on first use. p_reset issues a new
-- one (the old link stops working).
CREATE OR REPLACE FUNCTION public.my_calendar_token(p_reset boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_token text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sign in first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.players WHERE id = auth.uid()) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'No player profile for this account';
  END IF;
  IF p_reset THEN
    DELETE FROM public.calendar_feed_tokens WHERE player_id = auth.uid();
  END IF;
  INSERT INTO public.calendar_feed_tokens (player_id, token)
  VALUES (auth.uid(), replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  ON CONFLICT (player_id) DO NOTHING;
  SELECT token INTO v_token FROM public.calendar_feed_tokens WHERE player_id = auth.uid();
  RETURN v_token;
END;
$function$;
REVOKE ALL ON FUNCTION public.my_calendar_token(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_calendar_token(boolean) TO authenticated, service_role;

-- ── 6. Umpire rota ─────────────────────────────────────────────────────────
ALTER TABLE public.umpire_assignments
  ADD COLUMN IF NOT EXISTS tournament_id uuid REFERENCES public.tournaments(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS court text,
  ADD COLUMN IF NOT EXISTS note text;
CREATE INDEX IF NOT EXISTS umpire_assignments_tournament_idx ON public.umpire_assignments (tournament_id, start_time);
CREATE INDEX IF NOT EXISTS umpire_assignments_user_idx ON public.umpire_assignments (user_id, start_time);

DROP POLICY IF EXISTS "Organisers manage their tournament umpire rota" ON public.umpire_assignments;
CREATE POLICY "Organisers manage their tournament umpire rota" ON public.umpire_assignments
  FOR ALL TO authenticated
  USING (tournament_id IS NOT NULL AND public.is_tournament_manager(tournament_id))
  WITH CHECK (tournament_id IS NOT NULL AND public.is_tournament_manager(tournament_id));

-- A time-window assignment lets its umpire score matches of its own tournament only.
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
            AND (
              assignment.tournament_id IS NULL
              OR assignment.tournament_id = (SELECT tm.tournament_id FROM public.tournament_matches tm WHERE tm.id = p_match_id)
            )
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

-- Tell the official about their slot.
CREATE OR REPLACE FUNCTION public.notify_umpire_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_tname text;
  v_title text;
  v_body text;
BEGIN
  IF NEW.tournament_id IS NULL OR NEW.user_id IS NULL OR NEW.user_id = auth.uid() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.court IS NOT DISTINCT FROM OLD.court
     AND NEW.start_time IS NOT DISTINCT FROM OLD.start_time
     AND NEW.end_time IS NOT DISTINCT FROM OLD.end_time
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT name INTO v_tname FROM public.tournaments WHERE id = NEW.tournament_id;
    v_title := 'Umpire rota: ' || COALESCE(public.court_spoken_label(NEW.court), 'any court');
    v_body := COALESCE(v_tname, 'Tournament')
      || CASE WHEN NEW.start_time IS NOT NULL
              THEN ', ' || to_char(NEW.start_time AT TIME ZONE 'Asia/Kolkata', 'FMDD Mon, FMHH12:MI AM')
                   || CASE WHEN NEW.end_time IS NOT NULL
                           THEN '–' || to_char(NEW.end_time AT TIME ZONE 'Asia/Kolkata', 'FMHH12:MI AM') ELSE '' END
              ELSE '' END
      || CASE WHEN NULLIF(btrim(NEW.note), '') IS NOT NULL THEN '. ' || btrim(NEW.note) ELSE '' END;
    INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
    VALUES (NEW.user_id, v_title, v_body, 'tournament', '/officiate', false);
    INSERT INTO public.notification_queue (player_id, title, body) VALUES (NEW.user_id, v_title, v_body);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'rota notification failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_umpire_assignment() FROM PUBLIC, anon;
DROP TRIGGER IF EXISTS trg_notify_umpire_assignment ON public.umpire_assignments;
CREATE TRIGGER trg_notify_umpire_assignment
  AFTER INSERT OR UPDATE ON public.umpire_assignments
  FOR EACH ROW EXECUTE FUNCTION public.notify_umpire_assignment();

-- ── 7. Umpire sign-up ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tournament_official_volunteers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'UMPIRE' CHECK (role IN ('UMPIRE', 'REFEREE')),
  availability text,
  note text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  UNIQUE (tournament_id, player_id)
);
CREATE INDEX IF NOT EXISTS tournament_official_volunteers_tournament_idx
  ON public.tournament_official_volunteers (tournament_id, status);
ALTER TABLE public.tournament_official_volunteers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tournament_official_volunteers FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_official_volunteers TO authenticated;
GRANT ALL ON TABLE public.tournament_official_volunteers TO service_role;

DROP POLICY IF EXISTS volunteers_read ON public.tournament_official_volunteers;
CREATE POLICY volunteers_read ON public.tournament_official_volunteers
  FOR SELECT TO authenticated
  USING (player_id = (SELECT auth.uid()) OR public.is_tournament_manager(tournament_id));

DROP POLICY IF EXISTS volunteers_offer ON public.tournament_official_volunteers;
CREATE POLICY volunteers_offer ON public.tournament_official_volunteers
  FOR INSERT TO authenticated
  WITH CHECK (
    player_id = (SELECT auth.uid())
    AND status = 'pending'
    AND EXISTS (SELECT 1 FROM public.tournaments t
                 WHERE t.id = tournament_id AND t.status NOT IN ('draft', 'deleted', 'completed', 'archived'))
  );

DROP POLICY IF EXISTS volunteers_update ON public.tournament_official_volunteers;
CREATE POLICY volunteers_update ON public.tournament_official_volunteers
  FOR UPDATE TO authenticated
  USING (public.is_tournament_manager(tournament_id) OR (player_id = (SELECT auth.uid()) AND status = 'pending'))
  WITH CHECK (public.is_tournament_manager(tournament_id) OR (player_id = (SELECT auth.uid()) AND status = 'pending'));

DROP POLICY IF EXISTS volunteers_withdraw ON public.tournament_official_volunteers;
CREATE POLICY volunteers_withdraw ON public.tournament_official_volunteers
  FOR DELETE TO authenticated
  USING (player_id = (SELECT auth.uid()) OR public.is_tournament_manager(tournament_id));

-- Organisers hear about new offers; volunteers hear when one is declined
-- (an accepted offer adds them as an official, which already notifies them).
CREATE OR REPLACE FUNCTION public.notify_official_volunteer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_tname text;
  v_name text;
  v_mgr uuid;
BEGIN
  BEGIN
    SELECT name INTO v_tname FROM public.tournaments WHERE id = NEW.tournament_id;
    IF TG_OP = 'INSERT' THEN
      SELECT full_name INTO v_name FROM public.players WHERE id = NEW.player_id;
      FOR v_mgr IN
        SELECT DISTINCT u FROM (
          SELECT created_by AS u FROM public.tournaments WHERE id = NEW.tournament_id
          UNION
          SELECT user_id FROM public.tournament_officials WHERE tournament_id = NEW.tournament_id AND role = 'ORGANIZER'
        ) x WHERE u IS NOT NULL AND u <> NEW.player_id
      LOOP
        INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
        VALUES (v_mgr,
                COALESCE(v_name, 'A member') || ' offered to ' || CASE WHEN NEW.role = 'REFEREE' THEN 'referee' ELSE 'umpire' END,
                COALESCE(v_tname, 'Your tournament') || COALESCE(': ' || NULLIF(btrim(NEW.availability), ''), '') || '. Accept or decline in Manager → Setup → Officials.',
                'tournament', '/tournament-admin?id=' || NEW.tournament_id || '&tab=officials', false);
      END LOOP;
    ELSIF TG_OP = 'UPDATE' AND NEW.status = 'declined' AND OLD.status IS DISTINCT FROM 'declined' THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
      VALUES (NEW.player_id, 'Thanks for offering to help',
              COALESCE(v_tname, 'The tournament') || ' has enough officials this time.',
              'tournament', '/tournaments/' || NEW.tournament_id, false);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'volunteer notification failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_official_volunteer() FROM PUBLIC, anon;
DROP TRIGGER IF EXISTS trg_notify_official_volunteer ON public.tournament_official_volunteers;
CREATE TRIGGER trg_notify_official_volunteer
  AFTER INSERT OR UPDATE ON public.tournament_official_volunteers
  FOR EACH ROW EXECUTE FUNCTION public.notify_official_volunteer();

-- ── 8. Tournament recap notice ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_tournament_recap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_pid uuid;
  v_title text;
  v_body text;
BEGIN
  IF NEW.status <> 'completed' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;
  BEGIN
    v_title := 'Your ' || COALESCE(NEW.name, 'tournament') || ' recap';
    v_body := 'Your matches, results and certificate in one place. Share it with your partner.';
    FOR v_pid IN
      SELECT DISTINCT p
        FROM public.tournament_matches m
        CROSS JOIN LATERAL unnest(ARRAY[m.player1_id, m.player2_id, m.player3_id, m.player4_id]) AS p
       WHERE m.tournament_id = NEW.id AND p IS NOT NULL
    LOOP
      INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
      VALUES (v_pid, v_title, v_body, 'tournament', '/tournaments/' || NEW.id || '/recap', false);
      INSERT INTO public.notification_queue (player_id, title, body) VALUES (v_pid, v_title, v_body);
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'recap notification failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_tournament_recap() FROM PUBLIC, anon;
DROP TRIGGER IF EXISTS trg_notify_tournament_recap ON public.tournaments;
CREATE TRIGGER trg_notify_tournament_recap
  AFTER UPDATE OF status ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION public.notify_tournament_recap();

COMMIT;
