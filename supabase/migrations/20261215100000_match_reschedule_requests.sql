-- Reschedule requests for scheduled tournament matches.
--
-- Once a match has a time, a player on it can ask to move it:
--   1. request_match_reschedule: the player proposes a new time and says why.
--      Their partner and opponents (every other linked player on the match)
--      are asked in the app. Slots with no app account can't be asked; the
--      request names them so the officials know.
--   2. respond_match_reschedule: each of them approves or declines. One
--      decline closes the request. When everyone has approved (or nobody
--      could be asked) it goes to the tournament's organisers and referees.
--   3. decide_match_reschedule: an organiser (is_tournament_manager) or a
--      REFEREE approves or rejects. Approving moves the match through
--      admin_update_tournament_match, so the audit log, the schedule revision
--      and the usual schedule-change alerts all happen as for any move.
--   4. cancel_match_reschedule: the player who asked can withdraw it.
-- A request closes ("expired") when its match starts, finishes or is moved
-- some other way while the request is still open.
--
-- Reads go through get_match_reschedule / list_open_match_reschedules, which
-- only answer the match's own players and the tournament's officials.
-- Every step notifies in-app (notifications) and by push (notification_queue).
--
-- Rollback: supabase/rollbacks/20261215100000_match_reschedule_requests.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.match_reschedule_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id       uuid NOT NULL REFERENCES public.tournament_matches(id) ON DELETE CASCADE,
  tournament_id  uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  requested_by   uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  original_at    timestamptz,
  original_court text,
  proposed_at    timestamptz NOT NULL,
  reason         text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 300),
  -- Players who must approve first (partner + opponents with an account).
  needed         uuid[] NOT NULL DEFAULT '{}',
  -- Side labels of slots that have no account, for the officials.
  not_asked      text[] NOT NULL DEFAULT '{}',
  status         text NOT NULL DEFAULT 'awaiting_players'
                 CHECK (status IN ('awaiting_players', 'awaiting_officials', 'approved', 'rejected',
                                   'declined', 'cancelled', 'expired')),
  decided_by     uuid,
  decided_at     timestamptz,
  decision_note  text CHECK (decision_note IS NULL OR char_length(decision_note) <= 300),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS match_reschedule_requests_one_open
  ON public.match_reschedule_requests (match_id)
  WHERE status IN ('awaiting_players', 'awaiting_officials');
CREATE INDEX IF NOT EXISTS match_reschedule_requests_tournament_idx
  ON public.match_reschedule_requests (tournament_id, status);

CREATE TABLE IF NOT EXISTS public.match_reschedule_responses (
  request_id   uuid NOT NULL REFERENCES public.match_reschedule_requests(id) ON DELETE CASCADE,
  player_id    uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  approved     boolean NOT NULL,
  note         text CHECK (note IS NULL OR char_length(note) <= 300),
  responded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, player_id)
);

-- No direct access: every read and write goes through the functions below.
ALTER TABLE public.match_reschedule_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_reschedule_responses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_reschedule_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.match_reschedule_responses FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.match_reschedule_requests TO service_role;
GRANT ALL ON public.match_reschedule_responses TO service_role;

-- ---------- helpers ----------
CREATE OR REPLACE FUNCTION public.reschedule_time_label(p_at timestamptz)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN p_at IS NULL THEN 'no time'
              ELSE btrim(to_char(p_at AT TIME ZONE 'Asia/Kolkata', 'Dy FMDD Mon, FMHH12:MI AM')) END;
$function$;

-- In-app notice, plus a push unless p_push is false.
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
      INSERT INTO public.notification_queue (player_id, title, body)
      VALUES (p_who, p_title, p_body);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reschedule notification failed for %: %', p_who, SQLERRM;
  END;
END;
$function$;

-- The tournament's creator, organisers and referees, as player ids: notices
-- reference players(id), and some are stored under their login id instead,
-- so a login id is mapped to its player by e-mail (as is_my_player_id does).
CREATE OR REPLACE FUNCTION public.reschedule_officials(p_tournament_id uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT DISTINCT COALESCE(
           (SELECT p.id FROM public.players p WHERE p.id = s.u),
           (SELECT p.id FROM public.players p
              JOIN auth.users au ON lower(au.email) IN (lower(p.email), lower(p.iisc_email))
             WHERE au.id = s.u
             ORDER BY p.id LIMIT 1),
           s.u)
    FROM (
      SELECT t.created_by AS u FROM public.tournaments t WHERE t.id = p_tournament_id
      UNION
      SELECT o.user_id FROM public.tournament_officials o
       WHERE o.tournament_id = p_tournament_id AND o.role IN ('ORGANIZER', 'REFEREE')
    ) s
   WHERE s.u IS NOT NULL;
$function$;

CREATE OR REPLACE FUNCTION public.can_decide_match_reschedule(p_tournament_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL
     AND (public.is_tournament_manager(p_tournament_id)
          OR public.is_tournament_official(p_tournament_id, 'REFEREE'));
$function$;

CREATE OR REPLACE FUNCTION public.reschedule_match_label(p_match public.tournament_matches)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT format('%s v %s (%s %s)',
                COALESCE(NULLIF(btrim(p_match.team1_label), ''), 'TBD'),
                COALESCE(NULLIF(btrim(p_match.team2_label), ''), 'TBD'),
                p_match.category,
                COALESCE(NULLIF(btrim(p_match.round_name), ''), p_match.match_code));
$function$;

-- ---------- 1. request ----------
CREATE OR REPLACE FUNCTION public.request_match_reschedule(
  p_match_id uuid,
  p_player_id uuid,
  p_proposed_at timestamptz,
  p_reason text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_m public.tournament_matches%ROWTYPE;
  v_t public.tournaments%ROWTYPE;
  v_slots uuid[];
  v_needed uuid[];
  v_not_asked text[] := '{}';
  v_id uuid;
  v_name text;
  v_link text;
  v_label text;
  v_who uuid;
  v_count integer;
BEGIN
  IF auth.uid() IS NULL OR p_player_id IS NULL OR NOT public.is_my_player_id(p_player_id) THEN
    RAISE EXCEPTION 'You can only ask for your own match' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_m FROM public.tournament_matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (p_player_id = ANY (ARRAY_REMOVE(ARRAY[v_m.player1_id, v_m.player2_id, v_m.player3_id, v_m.player4_id], NULL))) THEN
    RAISE EXCEPTION 'You can only ask for your own match' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_t FROM public.tournaments WHERE id = v_m.tournament_id;
  IF v_t.status IN ('draft', 'deleted') THEN
    RAISE EXCEPTION 'This tournament isn''t taking reschedule requests' USING ERRCODE = '55000';
  END IF;
  IF lower(COALESCE(v_m.status, '')) NOT IN ('scheduled', 'pending') OR v_m.scheduled_at IS NULL THEN
    RAISE EXCEPTION 'Only a match with a scheduled time can be rescheduled' USING ERRCODE = '55000';
  END IF;
  IF p_proposed_at IS NULL OR p_proposed_at < now() + interval '10 minutes' OR p_proposed_at > now() + interval '60 days' THEN
    RAISE EXCEPTION 'Pick a new time at least 10 minutes from now' USING ERRCODE = '22023';
  END IF;
  IF p_proposed_at = v_m.scheduled_at THEN
    RAISE EXCEPTION 'That is already the match''s time' USING ERRCODE = '22023';
  END IF;
  IF char_length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Say briefly why (3 to 300 characters)' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.match_reschedule_requests
              WHERE match_id = p_match_id AND status IN ('awaiting_players', 'awaiting_officials')) THEN
    RAISE EXCEPTION 'This match already has a reschedule request waiting' USING ERRCODE = '23505';
  END IF;
  SELECT count(*) INTO v_count FROM public.match_reschedule_requests
   WHERE match_id = p_match_id AND requested_by = p_player_id;
  IF v_count >= 3 THEN
    RAISE EXCEPTION 'You have already asked 3 times for this match; speak to the organisers' USING ERRCODE = '54000';
  END IF;

  v_slots := ARRAY[v_m.player1_id, v_m.player3_id, v_m.player2_id, v_m.player4_id];
  SELECT COALESCE(array_agg(DISTINCT s), '{}') INTO v_needed
    FROM unnest(v_slots) s WHERE s IS NOT NULL AND s <> p_player_id;
  -- Sides with nobody linked: name them for the officials.
  IF v_m.player1_id IS NULL AND v_m.player3_id IS NULL THEN
    v_not_asked := v_not_asked || COALESCE(NULLIF(btrim(v_m.team1_label), ''), 'Side 1');
  END IF;
  IF v_m.player2_id IS NULL AND v_m.player4_id IS NULL THEN
    v_not_asked := v_not_asked || COALESCE(NULLIF(btrim(v_m.team2_label), ''), 'Side 2');
  END IF;

  INSERT INTO public.match_reschedule_requests
    (match_id, tournament_id, requested_by, original_at, original_court, proposed_at, reason, needed, not_asked, status)
  VALUES
    (p_match_id, v_m.tournament_id, p_player_id, v_m.scheduled_at, v_m.court_number, p_proposed_at, btrim(p_reason),
     v_needed, v_not_asked, CASE WHEN cardinality(v_needed) > 0 THEN 'awaiting_players' ELSE 'awaiting_officials' END)
  RETURNING id INTO v_id;

  SELECT full_name INTO v_name FROM public.players WHERE id = p_player_id;
  v_link := format('/tournaments/%s/matches/%s', v_m.tournament_id, p_match_id);
  v_label := public.reschedule_match_label(v_m);

  IF cardinality(v_needed) > 0 THEN
    FOREACH v_who IN ARRAY v_needed LOOP
      PERFORM public.reschedule_notify(v_who, 'Reschedule request',
        format('%s asks to move %s from %s to %s. Reason: %s. Approve or decline in the app.',
               COALESCE(v_name, 'A player'), v_label, public.reschedule_time_label(v_m.scheduled_at),
               public.reschedule_time_label(p_proposed_at), btrim(p_reason)),
        v_link);
    END LOOP;
  ELSE
    FOR v_who IN SELECT public.reschedule_officials(v_m.tournament_id) LOOP
      PERFORM public.reschedule_notify(v_who, 'Reschedule request to decide',
        format('%s asks to move %s to %s. Reason: %s.', COALESCE(v_name, 'A player'), v_label,
               public.reschedule_time_label(p_proposed_at), btrim(p_reason)),
        v_link);
    END LOOP;
  END IF;

  RETURN jsonb_build_object('id', v_id, 'status',
    CASE WHEN cardinality(v_needed) > 0 THEN 'awaiting_players' ELSE 'awaiting_officials' END);
END;
$function$;

-- ---------- 2. partner / opponents respond ----------
CREATE OR REPLACE FUNCTION public.respond_match_reschedule(
  p_request_id uuid,
  p_player_id uuid,
  p_approve boolean,
  p_note text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_r public.match_reschedule_requests%ROWTYPE;
  v_m public.tournament_matches%ROWTYPE;
  v_name text;
  v_link text;
  v_label text;
  v_who uuid;
  v_pending integer;
BEGIN
  IF auth.uid() IS NULL OR p_player_id IS NULL OR NOT public.is_my_player_id(p_player_id) THEN
    RAISE EXCEPTION 'You can only answer for yourself' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_r FROM public.match_reschedule_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT (p_player_id = ANY (v_r.needed)) THEN
    RAISE EXCEPTION 'This request isn''t waiting for you' USING ERRCODE = '42501';
  END IF;
  IF v_r.status <> 'awaiting_players' THEN
    RAISE EXCEPTION 'This request is no longer waiting for players' USING ERRCODE = '55000';
  END IF;
  IF p_note IS NOT NULL AND char_length(p_note) > 300 THEN
    RAISE EXCEPTION 'Keep the note under 300 characters' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.match_reschedule_responses (request_id, player_id, approved, note)
  VALUES (p_request_id, p_player_id, p_approve, NULLIF(btrim(COALESCE(p_note, '')), ''))
  ON CONFLICT (request_id, player_id)
  DO UPDATE SET approved = EXCLUDED.approved, note = EXCLUDED.note, responded_at = now();

  SELECT * INTO v_m FROM public.tournament_matches WHERE id = v_r.match_id;
  SELECT full_name INTO v_name FROM public.players WHERE id = p_player_id;
  v_link := format('/tournaments/%s/matches/%s', v_r.tournament_id, v_r.match_id);
  v_label := public.reschedule_match_label(v_m);

  IF NOT p_approve THEN
    UPDATE public.match_reschedule_requests SET status = 'declined', updated_at = now() WHERE id = p_request_id;
    FOREACH v_who IN ARRAY (v_r.needed || v_r.requested_by) LOOP
      CONTINUE WHEN v_who = p_player_id;
      PERFORM public.reschedule_notify(v_who, 'Reschedule declined',
        format('%s declined moving %s to %s. The match stays at %s.%s', COALESCE(v_name, 'A player'), v_label,
               public.reschedule_time_label(v_r.proposed_at), public.reschedule_time_label(v_m.scheduled_at),
               CASE WHEN NULLIF(btrim(COALESCE(p_note, '')), '') IS NULL THEN '' ELSE ' Note: ' || btrim(p_note) END),
        v_link);
    END LOOP;
    RETURN jsonb_build_object('status', 'declined');
  END IF;

  SELECT count(*) INTO v_pending FROM unnest(v_r.needed) n
   WHERE NOT EXISTS (SELECT 1 FROM public.match_reschedule_responses x
                      WHERE x.request_id = p_request_id AND x.player_id = n AND x.approved);
  IF v_pending > 0 THEN
    RETURN jsonb_build_object('status', 'awaiting_players', 'waiting_for', v_pending);
  END IF;

  UPDATE public.match_reschedule_requests SET status = 'awaiting_officials', updated_at = now() WHERE id = p_request_id;
  FOR v_who IN SELECT public.reschedule_officials(v_r.tournament_id) LOOP
    PERFORM public.reschedule_notify(v_who, 'Reschedule request to decide',
      format('All players on %s agree to move it to %s. Reason: %s.%s', v_label,
             public.reschedule_time_label(v_r.proposed_at), v_r.reason,
             CASE WHEN cardinality(v_r.not_asked) > 0
                  THEN format(' Not asked (no app account): %s.', array_to_string(v_r.not_asked, ', ')) ELSE '' END),
      v_link);
  END LOOP;
  FOREACH v_who IN ARRAY (v_r.needed || v_r.requested_by) LOOP
    PERFORM public.reschedule_notify(v_who, 'Reschedule sent to the organisers',
      format('Everyone agreed to move %s to %s. The organisers decide next.', v_label,
             public.reschedule_time_label(v_r.proposed_at)),
      v_link);
  END LOOP;
  RETURN jsonb_build_object('status', 'awaiting_officials');
END;
$function$;

-- ---------- 3. officials decide ----------
CREATE OR REPLACE FUNCTION public.decide_match_reschedule(
  p_request_id uuid,
  p_approve boolean,
  p_note text DEFAULT NULL,
  p_court text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_r public.match_reschedule_requests%ROWTYPE;
  v_m public.tournament_matches%ROWTYPE;
  v_patch jsonb;
  v_link text;
  v_label text;
  v_who uuid;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  SELECT * INTO v_r FROM public.match_reschedule_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_decide_match_reschedule(v_r.tournament_id) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers and referees can decide' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN
    RAISE EXCEPTION 'Keep the note under 300 characters' USING ERRCODE = '22023';
  END IF;
  IF p_approve AND v_r.status <> 'awaiting_officials' THEN
    RAISE EXCEPTION 'The players haven''t all agreed yet' USING ERRCODE = '55000';
  END IF;
  IF NOT p_approve AND v_r.status NOT IN ('awaiting_players', 'awaiting_officials') THEN
    RAISE EXCEPTION 'This request is already closed' USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_m FROM public.tournament_matches WHERE id = v_r.match_id FOR UPDATE;
  v_link := format('/tournaments/%s/matches/%s', v_r.tournament_id, v_r.match_id);
  v_label := public.reschedule_match_label(v_m);

  -- Close the request first, so the move below doesn't expire it.
  UPDATE public.match_reschedule_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(), decided_at = now(), decision_note = v_note, updated_at = now()
   WHERE id = p_request_id;

  IF p_approve THEN
    IF lower(COALESCE(v_m.status, '')) NOT IN ('scheduled', 'pending') THEN
      RAISE EXCEPTION 'This match has already started or finished' USING ERRCODE = '55000';
    END IF;
    v_patch := jsonb_build_object('scheduled_at', v_r.proposed_at, 'reminder_sent', false);
    IF lower(v_m.status) = 'pending' THEN
      v_patch := v_patch || jsonb_build_object('status', 'scheduled');
    END IF;
    IF NULLIF(btrim(COALESCE(p_court, '')), '') IS NOT NULL THEN
      v_patch := v_patch || jsonb_build_object('court_number', btrim(p_court));
    END IF;
    PERFORM public.admin_update_tournament_match(
      v_r.match_id, v_patch, left('Reschedule request approved: ' || v_r.reason, 500), gen_random_uuid());
  END IF;

  FOREACH v_who IN ARRAY (v_r.needed || v_r.requested_by) LOOP
    PERFORM public.reschedule_notify(v_who,
      CASE WHEN p_approve THEN 'Match rescheduled' ELSE 'Reschedule not approved' END,
      CASE WHEN p_approve
           THEN format('%s now starts %s%s.%s', v_label, public.reschedule_time_label(v_r.proposed_at),
                       CASE WHEN NULLIF(btrim(COALESCE(p_court, '')), '') IS NULL THEN ''
                            ELSE ' on court ' || btrim(p_court) END,
                       CASE WHEN v_note IS NULL THEN '' ELSE ' Note: ' || v_note END)
           ELSE format('The organisers kept %s at %s.%s', v_label, public.reschedule_time_label(v_m.scheduled_at),
                       CASE WHEN v_note IS NULL THEN '' ELSE ' Note: ' || v_note END) END,
      v_link,
      -- An approved move already pushes the usual "schedule updated" alert.
      NOT p_approve);
  END LOOP;
  RETURN jsonb_build_object('status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END);
END;
$function$;

-- ---------- 4. withdraw ----------
CREATE OR REPLACE FUNCTION public.cancel_match_reschedule(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_r public.match_reschedule_requests%ROWTYPE;
  v_m public.tournament_matches%ROWTYPE;
  v_who uuid;
BEGIN
  SELECT * INTO v_r FROM public.match_reschedule_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.is_my_player_id(v_r.requested_by) THEN
    RAISE EXCEPTION 'Only the player who asked can withdraw it' USING ERRCODE = '42501';
  END IF;
  IF v_r.status NOT IN ('awaiting_players', 'awaiting_officials') THEN
    RETURN;
  END IF;
  UPDATE public.match_reschedule_requests SET status = 'cancelled', updated_at = now() WHERE id = p_request_id;
  SELECT * INTO v_m FROM public.tournament_matches WHERE id = v_r.match_id;
  FOREACH v_who IN ARRAY v_r.needed LOOP
    PERFORM public.reschedule_notify(v_who, 'Reschedule request withdrawn',
      format('The request to move %s was withdrawn. The match stays at %s.', public.reschedule_match_label(v_m),
             public.reschedule_time_label(v_m.scheduled_at)),
      format('/tournaments/%s/matches/%s', v_r.tournament_id, v_r.match_id));
  END LOOP;
END;
$function$;

-- ---------- reads ----------
CREATE OR REPLACE FUNCTION public.reschedule_request_json(p_r public.match_reschedule_requests)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'id', p_r.id,
    'match_id', p_r.match_id,
    'tournament_id', p_r.tournament_id,
    'status', p_r.status,
    'requested_by', p_r.requested_by,
    'requester_name', (SELECT full_name FROM public.players WHERE id = p_r.requested_by),
    'original_at', p_r.original_at,
    'original_court', p_r.original_court,
    'proposed_at', p_r.proposed_at,
    'reason', p_r.reason,
    'not_asked', to_jsonb(p_r.not_asked),
    'decision_note', p_r.decision_note,
    'decided_at', p_r.decided_at,
    'created_at', p_r.created_at,
    'responses', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'player_id', n,
               'name', (SELECT full_name FROM public.players WHERE id = n),
               'approved', x.approved,
               'note', x.note,
               'responded_at', x.responded_at) ORDER BY x.responded_at NULLS LAST)
        FROM unnest(p_r.needed) n
        LEFT JOIN public.match_reschedule_responses x ON x.request_id = p_r.id AND x.player_id = n), '[]'::jsonb)
  );
$function$;

-- The match page: this match's recent requests, for its players and officials.
CREATE OR REPLACE FUNCTION public.get_match_reschedule(p_match_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_m public.tournament_matches%ROWTYPE;
  v_decide boolean;
  v_mine boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('can_decide', false, 'requests', '[]'::jsonb);
  END IF;
  SELECT * INTO v_m FROM public.tournament_matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('can_decide', false, 'requests', '[]'::jsonb);
  END IF;
  v_decide := public.can_decide_match_reschedule(v_m.tournament_id);
  v_mine := EXISTS (SELECT 1 FROM unnest(ARRAY[v_m.player1_id, v_m.player2_id, v_m.player3_id, v_m.player4_id]) s
                     WHERE s IS NOT NULL AND public.is_my_player_id(s));
  IF NOT (v_decide OR v_mine) THEN
    RETURN jsonb_build_object('can_decide', false, 'requests', '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object(
    'can_decide', v_decide,
    'requests', COALESCE((
      SELECT jsonb_agg(public.reschedule_request_json(r) ORDER BY r.created_at DESC)
        FROM public.match_reschedule_requests r
       WHERE r.id IN (SELECT x.id FROM public.match_reschedule_requests x
                       WHERE x.match_id = p_match_id ORDER BY x.created_at DESC LIMIT 5)), '[]'::jsonb));
END;
$function$;

-- Officials' list: open requests of one tournament.
CREATE OR REPLACE FUNCTION public.list_open_match_reschedules(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.can_decide_match_reschedule(p_tournament_id) THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(public.reschedule_request_json(r)
                     || jsonb_build_object('match_label', public.reschedule_match_label(m), 'match_code', m.match_code)
                     ORDER BY (r.status = 'awaiting_officials') DESC, r.created_at)
      FROM public.match_reschedule_requests r
      JOIN public.tournament_matches m ON m.id = r.match_id
     WHERE r.tournament_id = p_tournament_id
       AND r.status IN ('awaiting_players', 'awaiting_officials')), '[]'::jsonb);
END;
$function$;

-- ---------- close open requests when the match moves on ----------
CREATE OR REPLACE FUNCTION public.expire_match_reschedule_requests()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_r public.match_reschedule_requests%ROWTYPE;
BEGIN
  IF NEW.scheduled_at IS NOT DISTINCT FROM OLD.scheduled_at
     AND lower(COALESCE(NEW.status, '')) IN ('scheduled', 'pending') THEN
    RETURN NEW;
  END IF;
  FOR v_r IN
    UPDATE public.match_reschedule_requests
       SET status = 'expired', updated_at = now()
     WHERE match_id = NEW.id AND status IN ('awaiting_players', 'awaiting_officials')
    RETURNING *
  LOOP
    PERFORM public.reschedule_notify(v_r.requested_by, 'Reschedule request closed',
      format('Your request to move %s closed because the match %s.', public.reschedule_match_label(NEW),
             CASE WHEN lower(COALESCE(NEW.status, '')) IN ('scheduled', 'pending')
                  THEN 'was moved to ' || public.reschedule_time_label(NEW.scheduled_at)
                  ELSE 'has started or finished' END),
      format('/tournaments/%s/matches/%s', NEW.tournament_id, NEW.id));
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'expire reschedule requests failed for %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_expire_match_reschedule_requests ON public.tournament_matches;
CREATE TRIGGER trg_expire_match_reschedule_requests
  AFTER UPDATE OF scheduled_at, status ON public.tournament_matches
  FOR EACH ROW EXECUTE FUNCTION public.expire_match_reschedule_requests();

-- ---------- grants ----------
REVOKE ALL ON FUNCTION public.reschedule_time_label(timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reschedule_notify(uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reschedule_officials(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reschedule_match_label(public.tournament_matches) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reschedule_request_json(public.match_reschedule_requests) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.expire_match_reschedule_requests() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_decide_match_reschedule(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_match_reschedule(uuid, uuid, timestamptz, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_match_reschedule(uuid, uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_match_reschedule(uuid, boolean, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_match_reschedule(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_match_reschedule(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_open_match_reschedules(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.reschedule_time_label(timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_decide_match_reschedule(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.request_match_reschedule(uuid, uuid, timestamptz, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.respond_match_reschedule(uuid, uuid, boolean, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.decide_match_reschedule(uuid, boolean, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_match_reschedule(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_match_reschedule(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_open_match_reschedules(uuid) TO authenticated, service_role;

COMMIT;
