-- Push queue: links, one bell entry per alert, and faster delivery.
--
-- Before (21 Dec 2026 review):
-- * notification_queue had no link, so batch-notifications sent pushes and
--   bell entries that open Home instead of the match / tournament.
-- * Every writer except enqueue_tournament_match_notifications also adds its
--   own bell entry, and batch-notifications added a second one.
-- * A finished match gave each player two pushes and two bell entries: the
--   personal "You won R1 #5. Next: …" (queue) and the generic "Match Result"
--   (dispatch_authoritative_match_alert). (The client added a third bell entry;
--   it stops in the same release.)
-- * The queue was sent every 15 minutes, so "Match started" and "court soon"
--   (written every 5 minutes) could arrive after they mattered.
--
-- Now: queue rows carry link and in_app_sent; writers that add their own bell
-- entry set in_app_sent; the generic result alert skips the match's players;
-- the queue is sent every 2 minutes. Functions are prod's definitions
-- (pg_get_functiondef, 21 Dec 2026) with only these changes.
-- Old batch-notifications keeps working (it selects named columns); deploy the
-- new one after this migration. Rollback: supabase/rollbacks/20261221120000_*.

BEGIN;

ALTER TABLE public.notification_queue
  ADD COLUMN IF NOT EXISTS link text,
  ADD COLUMN IF NOT EXISTS in_app_sent boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.notification_queue.link IS 'In-app path the push and bell entry open (e.g. /tournaments/<id>/matches/<id>); NULL opens Home.';
COMMENT ON COLUMN public.notification_queue.in_app_sent IS 'The writer already added the bell entry; batch-notifications only sends the push.';

CREATE OR REPLACE FUNCTION public.enqueue_tournament_match_notifications()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_name TEXT;
  v_winners UUID[];
  v_losers UUID[];
  v_next RECORD;
  v_title TEXT;
  v_body TEXT;
  v_opp TEXT;
  recipient UUID;
  v_link TEXT;
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  v_name := public.match_display_name(NEW.round_name, NEW.match_number, NEW.match_code);
  v_link := '/tournaments/' || NEW.tournament_id || '/matches/' || NEW.id;

  IF NEW.status = 'live' THEN
    FOREACH recipient IN ARRAY ARRAY(
      SELECT DISTINCT pid FROM unnest(ARRAY[NEW.player1_id, NEW.player2_id, NEW.player3_id, NEW.player4_id]) pid
       WHERE pid IS NOT NULL) LOOP
      INSERT INTO public.notification_queue (player_id, title, body, link)
      VALUES (recipient, '🏸 Match Started!', 'Your match ' || v_name || ' has started on court. Good luck!', v_link);
    END LOOP;
    RETURN NEW;
  END IF;

  IF NEW.status <> 'completed' THEN
    RETURN NEW;
  END IF;

  IF NEW.winner_side NOT IN (1, 2) THEN
    -- Unknown winner: the plain message, as before.
    FOREACH recipient IN ARRAY ARRAY(
      SELECT DISTINCT pid FROM unnest(ARRAY[NEW.player1_id, NEW.player2_id, NEW.player3_id, NEW.player4_id]) pid
       WHERE pid IS NOT NULL) LOOP
      INSERT INTO public.notification_queue (player_id, title, body, link)
      VALUES (recipient, '🏅 Match Completed', 'The result for ' || v_name || ' has been recorded.', v_link);
    END LOOP;
    RETURN NEW;
  END IF;

  v_winners := ARRAY(SELECT DISTINCT pid FROM unnest(
    CASE WHEN NEW.winner_side = 1 THEN ARRAY[NEW.player1_id, NEW.player3_id] ELSE ARRAY[NEW.player2_id, NEW.player4_id] END) pid
    WHERE pid IS NOT NULL);
  v_losers := ARRAY(SELECT DISTINCT pid FROM unnest(
    CASE WHEN NEW.winner_side = 1 THEN ARRAY[NEW.player2_id, NEW.player4_id] ELSE ARRAY[NEW.player1_id, NEW.player3_id] END) pid
    WHERE pid IS NOT NULL);

  -- Winners: where they go next.
  v_title := '🏅 You won ' || v_name || '!';
  v_body := 'Well played.';
  IF NEW.advances_to_match IS NOT NULL THEN
    SELECT m.round_name, m.match_number, m.match_code, m.team1_label, m.team2_label INTO v_next
      FROM public.tournament_matches m
     WHERE m.tournament_id = NEW.tournament_id AND m.match_code = NEW.advances_to_match
     LIMIT 1;
    IF FOUND THEN
      v_opp := public.friendly_slot_label(CASE WHEN NEW.advances_to_position = 1 THEN v_next.team2_label ELSE v_next.team1_label END);
      v_body := 'Next: ' || public.match_display_name(v_next.round_name, v_next.match_number, v_next.match_code) || ' vs ' || v_opp || '.';
    END IF;
  ELSE
    v_body := 'Well played: that was the last match of the draw.';
  END IF;
  FOREACH recipient IN ARRAY v_winners LOOP
    INSERT INTO public.notification_queue (player_id, title, body, link) VALUES (recipient, v_title, v_body, v_link);
  END LOOP;

  -- Losers: a second chance (repechage) or the end of the road.
  IF NEW.advances_to_match_loser IS NOT NULL THEN
    SELECT m.round_name, m.match_number, m.match_code, m.team1_label, m.team2_label INTO v_next
      FROM public.tournament_matches m
     WHERE m.tournament_id = NEW.tournament_id AND m.match_code = NEW.advances_to_match_loser
     LIMIT 1;
  END IF;
  IF NEW.advances_to_match_loser IS NOT NULL AND FOUND THEN
    v_opp := public.friendly_slot_label(CASE WHEN NEW.advances_to_position_loser = 1 THEN v_next.team2_label ELSE v_next.team1_label END);
    v_title := '🔁 Second chance: you''re still in';
    v_body := 'You lost ' || v_name || ', but you play on in '
      || public.match_display_name(v_next.round_name, v_next.match_number, v_next.match_code)
      || ' vs ' || v_opp || '. Win it to rejoin the knockout.';
  ELSE
    v_title := '🏅 Match Completed';
    v_body := 'Result recorded for ' || v_name || '. Thanks for playing!';
  END IF;
  FOREACH recipient IN ARRAY v_losers LOOP
    INSERT INTO public.notification_queue (player_id, title, body, link) VALUES (recipient, v_title, v_body, v_link);
  END LOOP;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_court_soon()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
      INSERT INTO public.notification_queue (player_id, title, body, link, in_app_sent) VALUES (v_pid, v_title, v_body, v_link, true);
      INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
      VALUES (v_pid, v_title, v_body, 'tournament', v_link, false);
    END LOOP;
    UPDATE public.tournament_matches SET court_soon_alerted_at = now() WHERE id = r.id;
    v_alerted := v_alerted + 1;
  END LOOP;
  RETURN v_alerted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_tournament_official_added()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tname text;
  v_role text;
  v_title text;
  v_body text;
BEGIN
  IF NEW.user_id IS NULL OR NEW.user_id = auth.uid() THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT name INTO v_tname FROM public.tournaments WHERE id = NEW.tournament_id;
    v_role := CASE upper(NEW.role)
      WHEN 'ORGANIZER' THEN 'an organiser'
      WHEN 'REFEREE' THEN 'the referee'
      WHEN 'UMPIRE' THEN 'an umpire'
      ELSE lower(NEW.role) END;
    v_title := 'You''re an official at ' || COALESCE(v_tname, 'a tournament');
    v_body := 'You were added as ' || v_role || '. Open the tournament to see your tools.';
    INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
    VALUES (NEW.user_id, v_title, v_body, 'tournament', '/tournaments/' || NEW.tournament_id, false);
    INSERT INTO public.notification_queue (player_id, title, body, link, in_app_sent)
    VALUES (NEW.user_id, v_title, v_body, '/tournaments/' || NEW.tournament_id, true);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'official notification failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_tournament_recap()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
      INSERT INTO public.notification_queue (player_id, title, body, link, in_app_sent) VALUES (v_pid, v_title, v_body, '/tournaments/' || NEW.id || '/recap', true);
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'recap notification failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_umpire_assignment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
    INSERT INTO public.notification_queue (player_id, title, body, link, in_app_sent) VALUES (NEW.user_id, v_title, v_body, '/officiate', true);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'rota notification failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reschedule_notify(p_who uuid, p_title text, p_body text, p_link text, p_push boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_who IS NULL THEN
    RETURN;
  END IF;
  BEGIN
    INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
    VALUES (p_who, p_title, p_body, 'tournament_alert', p_link, false);
    IF p_push THEN
      INSERT INTO public.notification_queue (player_id, title, body, link, in_app_sent)
      VALUES (p_who, p_title, p_body, p_link, true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reschedule notification failed for %: %', p_who, SQLERRM;
  END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_follow_digest()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
    INSERT INTO public.notification_queue (player_id, title, body, link, in_app_sent) VALUES (r.user_id, v_title, v_body, r.link, true);
    INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
    VALUES (r.user_id, v_title, v_body, 'tournament', r.link, false);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispatch_authoritative_match_alert(p_match_id uuid, p_event_type text, p_title text, p_body text, p_version bigint DEFAULT 0, p_recipients uuid[] DEFAULT NULL::uuid[], p_link text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_match public.tournament_matches%ROWTYPE;
  v_match_players UUID[] := ARRAY[]::UUID[];
  v_candidate_recipients UUID[] := ARRAY[]::UUID[];
  v_uid UUID;
  v_player_rec public.players%ROWTYPE;
  v_delivered_count INTEGER := 0;
  v_skipped_count INTEGER := 0;
  v_deep_link TEXT;
BEGIN
  SELECT * INTO v_match FROM public.tournament_matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Match not found');
  END IF;

  -- Canonical deep link to the affected match, unless the caller gives one.
  v_deep_link := COALESCE(NULLIF(p_link, ''), format('/tournaments/%s/matches/%s', v_match.tournament_id, p_match_id));

  IF p_recipients IS NOT NULL THEN
    -- Targeted alert (check-in events, single-player calls): exactly these
    -- people, no followers or subscribers.
    SELECT COALESCE(array_agg(DISTINCT r), ARRAY[]::uuid[]) INTO v_candidate_recipients
      FROM unnest(p_recipients) r WHERE r IS NOT NULL;
  ELSE
    -- 1. Collect match participants
    IF v_match.player1_id IS NOT NULL THEN v_match_players := array_append(v_match_players, v_match.player1_id); END IF;
    IF v_match.player2_id IS NOT NULL THEN v_match_players := array_append(v_match_players, v_match.player2_id); END IF;
    IF v_match.player3_id IS NOT NULL THEN v_match_players := array_append(v_match_players, v_match.player3_id); END IF;
    IF v_match.player4_id IS NOT NULL THEN v_match_players := array_append(v_match_players, v_match.player4_id); END IF;

    -- Match competitors always candidates
    v_candidate_recipients := v_match_players;

    -- 2. Users following a competitor (Subscriptions page: mute, per-event toggles)
    IF cardinality(v_match_players) > 0 THEN
      SELECT array_agg(DISTINCT user_id) INTO v_candidate_recipients
      FROM (
        SELECT unnest(v_candidate_recipients) AS user_id
        UNION
        SELECT ups.user_id
        FROM public.user_player_subscriptions ups
        WHERE ups.player_id = ANY(v_match_players)
          AND ups.is_muted IS FALSE
          AND (
            (p_event_type = 'match_call' AND ups.notify_match_call) OR
            (p_event_type = 'schedule_change' AND ups.notify_schedule_change) OR
            (p_event_type = 'result' AND ups.notify_result) OR
            (p_event_type NOT IN ('match_call', 'schedule_change', 'result'))
          )
      ) sub;
    END IF;

    -- 3. Users subscribed to the tournament
    IF v_match.tournament_id IS NOT NULL THEN
      SELECT array_agg(DISTINCT user_id) INTO v_candidate_recipients
      FROM (
        SELECT unnest(v_candidate_recipients) AS user_id
        UNION
        SELECT uts.user_id
        FROM public.user_tournament_subscriptions uts
        WHERE uts.tournament_id = v_match.tournament_id
          AND uts.is_muted IS FALSE
          AND (
            (p_event_type = 'match_call' AND uts.notify_match_call) OR
            (p_event_type = 'schedule_change' AND uts.notify_schedule_change) OR
            (p_event_type = 'result' AND uts.notify_result) OR
            (p_event_type NOT IN ('match_call', 'schedule_change', 'result'))
          )
      ) sub_tour;
    END IF;
  END IF;

  -- Results: the players themselves already get a personal push and bell
  -- entry ("You won R1 #5. Next: …") from enqueue_tournament_match_notifications.
  -- This generic alert is for their followers and tournament subscribers only.
  IF p_recipients IS NULL AND p_event_type = 'result' AND cardinality(v_match_players) > 0 THEN
    v_candidate_recipients := ARRAY(
      SELECT u FROM unnest(v_candidate_recipients) u WHERE NOT (u = ANY (v_match_players))
    );
  END IF;

  IF v_candidate_recipients IS NULL OR cardinality(v_candidate_recipients) = 0 THEN
    RETURN jsonb_build_object(
      'success', true,
      'delivered_count', 0,
      'skipped_count', 0,
      'match_id', p_match_id
    );
  END IF;

  -- 4. Deduplicate and filter candidates (quiet hours, previous delivery)
  FOREACH v_uid IN ARRAY v_candidate_recipients
  LOOP
    SELECT * INTO v_player_rec FROM public.players WHERE id = v_uid;

    -- Alerts need both a player row (notifications.user_id) and a login
    -- (delivered_targeted_alerts.user_id). Guests without a login, or a login
    -- without a player profile, can't receive them; skip instead of failing.
    IF v_player_rec.id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_uid) THEN
      v_skipped_count := v_skipped_count + 1;
      CONTINUE;
    END IF;

    -- Respect quiet hours if enabled
    IF v_player_rec.quiet_hours_enabled IS TRUE THEN
      IF public.is_in_quiet_hours(v_player_rec.quiet_hours_start, v_player_rec.quiet_hours_end) THEN
        v_skipped_count := v_skipped_count + 1;
        CONTINUE;
      END IF;
    END IF;

    -- Deduplication check: Has this user already received this exact event and version?
    IF EXISTS (
      SELECT 1 FROM public.delivered_targeted_alerts
      WHERE user_id = v_uid
        AND match_id = p_match_id
        AND event_type = p_event_type
        AND event_version = p_version
        AND channel = 'in_app'
    ) THEN
      v_skipped_count := v_skipped_count + 1;
      CONTINUE;
    END IF;

    INSERT INTO public.notifications (user_id, title, message, type, link, is_read, created_at)
    VALUES (v_uid, p_title, p_body, 'tournament_alert', v_deep_link, false, now());

    INSERT INTO public.delivered_targeted_alerts (user_id, match_id, event_type, event_version, channel, status, created_at)
    VALUES (v_uid, p_match_id, p_event_type, p_version, 'in_app', 'sent', now());

    -- Queue the push. stamp_authoritative_notification_queue() ties this row
    -- to the in-app delivery above (match, event, version) and sets its expiry.
    -- Best-effort: the in-app alert is already recorded.
    BEGIN
      INSERT INTO public.scheduled_notifications (
        recipient_ids, channels, audience, tournament_id, title, body, link, status, scheduled_at
      ) VALUES (
        ARRAY[v_uid], ARRAY['push'], 'custom', v_match.tournament_id, p_title, p_body, v_deep_link, 'pending', now()
      );
    EXCEPTION
      WHEN unique_violation THEN
        NULL; -- this event is already queued for this recipient
      WHEN OTHERS THEN
        RAISE WARNING 'dispatch_authoritative_match_alert: push not queued for % (match %): % %',
          v_uid, p_match_id, SQLSTATE, SQLERRM;
    END;

    v_delivered_count := v_delivered_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'delivered_count', v_delivered_count,
    'skipped_count', v_skipped_count,
    'match_id', p_match_id,
    'event_type', p_event_type,
    'version', p_version,
    'link', v_deep_link
  );
END;
$function$;

SELECT cron.alter_job(
  (SELECT jobid FROM cron.job WHERE jobname = 'invoke-batch-notifications'),
  schedule := '*/2 * * * *'
);

COMMIT;
