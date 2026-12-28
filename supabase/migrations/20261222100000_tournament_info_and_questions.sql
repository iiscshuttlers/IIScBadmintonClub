-- Tournament info page + questions to the organisers.
--
-- 1. tournaments.info (jsonb): structured facts organisers fill in the
--    Tournament Manager's Settings tab, shown to everyone (signed out too) on
--    the tournament's Overview tab. Keys, each plain text, empty ones dropped:
--      rules        playing rules / scoring format
--      shuttle      shuttle type
--      reporting    reporting time
--      late_policy  late arrival and no-shows
--      dress_code   dress code
--      notes        anything else
--    Written only through set_tournament_info (tournament managers), which
--    trims, caps lengths and drops unknown keys. The column is public with the
--    rest of the tournament row.
--
-- 2. tournament_questions: a signed-in member asks the organisers a question
--    (3 to 500 characters, at most 5 waiting for an answer per person per
--    tournament). Tournament managers (is_tournament_manager: admins, the
--    creator, ORGANIZER officials) answer, pin an answer so it shows publicly
--    as Q&A, or hide a question. The asker sees their own questions; everyone
--    else sees pinned answers only. No direct table access: every read and
--    write goes through the functions below.
--    Alerts (in-app + push): a new question goes to the creator and ORGANIZER
--    officials; the first answer goes to the asker.
--
-- Needs 20261221120000_push_queue_links_and_dedupe (notification_queue.link
-- and in_app_sent).
-- Rollback: supabase/rollbacks/20261222100000_tournament_info_and_questions.rollback.sql

BEGIN;

-- ---------- 1. tournaments.info ----------
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS info jsonb;
COMMENT ON COLUMN public.tournaments.info IS
  'Tournament info for players (rules, shuttle, reporting, late_policy, dress_code, notes); written by set_tournament_info.';

ALTER TABLE public.tournaments DROP CONSTRAINT IF EXISTS tournaments_info_shape;
ALTER TABLE public.tournaments ADD CONSTRAINT tournaments_info_shape
  CHECK (info IS NULL OR (jsonb_typeof(info) = 'object' AND octet_length(info::text) <= 20000));

-- Known keys only, trimmed, capped, empty ones dropped; NULL when nothing is left.
-- Twin of parseTournamentInfo() in client/src/lib/tournamentInfo.ts.
CREATE OR REPLACE FUNCTION public.tournament_info_clean(p_info jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN count(*) = 0 THEN NULL ELSE jsonb_object_agg(k.key, k.val) END
    FROM (
      SELECT f.key, btrim(left(btrim(p_info ->> f.key), f.max_len)) AS val
        FROM (VALUES ('rules', 1000), ('shuttle', 300), ('reporting', 300),
                     ('late_policy', 600), ('dress_code', 300), ('notes', 2000)) AS f(key, max_len)
       WHERE jsonb_typeof(p_info) = 'object'
         AND jsonb_typeof(p_info -> f.key) = 'string'
    ) k
   WHERE k.val <> '';
$function$;

CREATE OR REPLACE FUNCTION public.set_tournament_info(p_tournament_id uuid, p_info jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_clean jsonb := public.tournament_info_clean(p_info);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_tournament_manager(p_tournament_id) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers can change its info' USING ERRCODE = '42501';
  END IF;
  UPDATE public.tournaments SET info = v_clean WHERE id = p_tournament_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament not found' USING ERRCODE = 'P0002';
  END IF;
  RETURN COALESCE(v_clean, '{}'::jsonb);
END;
$function$;

-- ---------- shared alert helpers ----------
-- In-app notice plus a push (the queue row carries the link; in_app_sent
-- because the bell entry is written here). Best-effort: never blocks the caller.
CREATE OR REPLACE FUNCTION public.tournament_member_alert(p_who uuid, p_title text, p_body text, p_link text)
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
    VALUES (p_who, p_title, p_body, 'tournament', p_link, false);
    INSERT INTO public.notification_queue (player_id, title, body, link, in_app_sent)
    VALUES (p_who, p_title, p_body, p_link, true);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'tournament alert failed for %: %', p_who, SQLERRM;
  END;
END;
$function$;

-- The tournament's creator and ORGANIZER officials as player ids. Notices
-- reference players(id) and some of these are stored under a login id, which
-- is mapped to its player by e-mail (as reschedule_officials does). Ids with
-- no player are left out.
CREATE OR REPLACE FUNCTION public.tournament_manager_player_ids(p_tournament_id uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT DISTINCT x.pid
    FROM (
      SELECT COALESCE(
               (SELECT p.id FROM public.players p WHERE p.id = s.u),
               (SELECT p.id FROM public.players p
                  JOIN auth.users au ON lower(au.email) IN (lower(p.email), lower(p.iisc_email))
                 WHERE au.id = s.u
                 ORDER BY p.is_guest NULLS LAST, p.created_at
                 LIMIT 1)) AS pid
        FROM (
          SELECT t.created_by AS u FROM public.tournaments t WHERE t.id = p_tournament_id
          UNION
          SELECT o.user_id FROM public.tournament_officials o
           WHERE o.tournament_id = p_tournament_id AND o.role = 'ORGANIZER'
        ) s
       WHERE s.u IS NOT NULL
    ) x
   WHERE x.pid IS NOT NULL;
$function$;

-- ---------- 2. questions ----------
CREATE TABLE IF NOT EXISTS public.tournament_questions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  asked_by      uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  question      text NOT NULL CHECK (char_length(btrim(question)) BETWEEN 3 AND 500),
  answer        text CHECK (answer IS NULL OR char_length(btrim(answer)) BETWEEN 1 AND 1000),
  answered_by   uuid,
  answered_at   timestamptz,
  pinned        boolean NOT NULL DEFAULT false,
  hidden        boolean NOT NULL DEFAULT false,
  -- Set when the asker takes the question back. The row stays so the daily
  -- limit still counts it (ask-then-withdraw can't spam the organisers).
  withdrawn_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tournament_questions_pin_needs_answer CHECK (NOT pinned OR (answer IS NOT NULL AND NOT hidden))
);
CREATE INDEX IF NOT EXISTS tournament_questions_tournament_idx
  ON public.tournament_questions (tournament_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tournament_questions_asker_idx
  ON public.tournament_questions (asked_by, tournament_id);

-- No direct access: reads and writes go through the functions below.
ALTER TABLE public.tournament_questions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournament_questions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.tournament_questions TO service_role;

CREATE OR REPLACE FUNCTION public.ask_tournament_question(p_tournament_id uuid, p_question text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := public.resolve_my_player_id();
  v_t public.tournaments%ROWTYPE;
  v_q text := btrim(COALESCE(p_question, ''));
  v_open integer;
  v_id uuid;
  v_name text;
  v_body text;
  v_who uuid;
BEGIN
  IF auth.uid() IS NULL OR v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in and set up your profile to ask a question' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_t FROM public.tournaments WHERE id = p_tournament_id;
  IF NOT FOUND OR lower(COALESCE(v_t.status, '')) NOT IN ('upcoming', 'active') THEN
    RAISE EXCEPTION 'This tournament isn''t taking questions' USING ERRCODE = '55000';
  END IF;
  IF char_length(v_q) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Write your question in 3 to 500 characters' USING ERRCODE = '22023';
  END IF;

  -- One ask at a time per person and tournament, so two quick taps can't both pass the limit.
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament_questions:' || p_tournament_id::text || ':' || v_me::text, 0));
  SELECT count(*) INTO v_open
    FROM public.tournament_questions
   WHERE tournament_id = p_tournament_id AND asked_by = v_me
     AND answer IS NULL AND NOT hidden AND withdrawn_at IS NULL;
  IF v_open >= 5 THEN
    RAISE EXCEPTION 'You have 5 questions waiting for an answer. Ask more once the organisers reply.' USING ERRCODE = '54000';
  END IF;
  -- Every question alerts the organisers, so withdrawn and hidden ones count
  -- towards a daily limit too.
  IF (SELECT count(*) FROM public.tournament_questions
       WHERE tournament_id = p_tournament_id AND asked_by = v_me
         AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'You''ve asked 10 questions today. Ask more tomorrow.' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.tournament_questions (tournament_id, asked_by, question)
  VALUES (p_tournament_id, v_me, v_q)
  RETURNING id INTO v_id;

  SELECT full_name INTO v_name FROM public.players WHERE id = v_me;
  v_body := COALESCE(NULLIF(btrim(v_name), ''), 'A player') || ' asks: '
    || CASE WHEN char_length(v_q) > 160 THEN left(v_q, 159) || '…' ELSE v_q END;
  FOR v_who IN SELECT public.tournament_manager_player_ids(p_tournament_id) LOOP
    CONTINUE WHEN v_who = v_me;
    PERFORM public.tournament_member_alert(v_who, 'New question: ' || COALESCE(v_t.name, 'your tournament'), v_body,
      '/tournaments/' || p_tournament_id || '?panel=organizer');
  END LOOP;

  RETURN jsonb_build_object('id', v_id, 'open_mine', v_open + 1);
END;
$function$;

CREATE OR REPLACE FUNCTION public.answer_tournament_question(p_question_id uuid, p_answer text, p_pin boolean DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_q public.tournament_questions%ROWTYPE;
  v_a text := btrim(COALESCE(p_answer, ''));
  v_first boolean;
  v_pinned boolean;
  v_tname text;
BEGIN
  SELECT * INTO v_q FROM public.tournament_questions WHERE id = p_question_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Question not found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NULL OR NOT public.is_tournament_manager(v_q.tournament_id) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers can answer questions' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_a) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Write an answer of up to 1000 characters' USING ERRCODE = '22023';
  END IF;
  IF v_q.withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'The player withdrew this question' USING ERRCODE = '55000';
  END IF;

  v_first := v_q.answer IS NULL;
  v_pinned := CASE WHEN v_q.hidden THEN false ELSE COALESCE(p_pin, v_q.pinned) END;
  UPDATE public.tournament_questions
     SET answer = v_a,
         answered_by = auth.uid(),
         answered_at = now(),
         pinned = v_pinned,
         updated_at = now()
   WHERE id = p_question_id;

  -- The first answer tells the asker; later edits don't push again.
  IF v_first AND NOT v_q.hidden AND v_q.asked_by IS DISTINCT FROM public.resolve_my_player_id() THEN
    SELECT name INTO v_tname FROM public.tournaments WHERE id = v_q.tournament_id;
    PERFORM public.tournament_member_alert(v_q.asked_by, 'Your question was answered',
      COALESCE(v_tname, 'Tournament') || ': '
        || CASE WHEN char_length(v_a) > 160 THEN left(v_a, 159) || '…' ELSE v_a END,
      '/tournaments/' || v_q.tournament_id || '/overview');
  END IF;

  RETURN jsonb_build_object('id', p_question_id, 'pinned', v_pinned, 'notified', v_first AND NOT v_q.hidden);
END;
$function$;

-- Pin / unpin an answered question, hide / unhide a question. Hiding unpins.
CREATE OR REPLACE FUNCTION public.set_tournament_question_state(p_question_id uuid, p_pinned boolean DEFAULT NULL, p_hidden boolean DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_q public.tournament_questions%ROWTYPE;
  v_hidden boolean;
  v_pinned boolean;
BEGIN
  SELECT * INTO v_q FROM public.tournament_questions WHERE id = p_question_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Question not found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NULL OR NOT public.is_tournament_manager(v_q.tournament_id) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers can change questions' USING ERRCODE = '42501';
  END IF;
  v_hidden := COALESCE(p_hidden, v_q.hidden);
  IF p_pinned IS TRUE AND v_q.answer IS NULL THEN
    RAISE EXCEPTION 'Answer the question before pinning it' USING ERRCODE = '55000';
  END IF;
  IF p_pinned IS TRUE AND v_hidden THEN
    RAISE EXCEPTION 'Unhide the question before pinning it' USING ERRCODE = '55000';
  END IF;
  v_pinned := CASE WHEN v_hidden THEN false ELSE COALESCE(p_pinned, v_q.pinned) END;
  UPDATE public.tournament_questions
     SET hidden = v_hidden, pinned = v_pinned, updated_at = now()
   WHERE id = p_question_id;
  RETURN jsonb_build_object('id', p_question_id, 'pinned', v_pinned, 'hidden', v_hidden);
END;
$function$;

-- The asker takes back a question nobody has answered yet.
CREATE OR REPLACE FUNCTION public.withdraw_tournament_question(p_question_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := public.resolve_my_player_id();
BEGIN
  IF auth.uid() IS NULL OR v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in to change your questions' USING ERRCODE = '42501';
  END IF;
  -- Kept as a withdrawn row (see withdrawn_at); readers leave it out.
  UPDATE public.tournament_questions
     SET withdrawn_at = now(), updated_at = now()
   WHERE id = p_question_id AND asked_by = v_me AND answer IS NULL AND withdrawn_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only your own unanswered questions can be withdrawn' USING ERRCODE = '55000';
  END IF;
  RETURN jsonb_build_object('id', p_question_id, 'withdrawn', true);
END;
$function$;

-- Questions a viewer may see: managers get every question (with the asker's
-- name); everyone else gets pinned answers plus, when signed in, their own.
-- Draft and trashed tournaments answer only their managers. Signed-out
-- visitors call this too (pinned Q&A is public).
CREATE OR REPLACE FUNCTION public.get_tournament_questions(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_manage boolean := auth.uid() IS NOT NULL AND public.is_tournament_manager(p_tournament_id);
  v_me uuid := CASE WHEN auth.uid() IS NULL THEN NULL ELSE public.resolve_my_player_id() END;
  v_rows jsonb;
  v_open integer := 0;
BEGIN
  SELECT lower(status) INTO v_status FROM public.tournaments WHERE id = p_tournament_id;
  IF v_status IS NULL OR (v_status IN ('draft', 'deleted') AND NOT v_manage) THEN
    RETURN jsonb_build_object('can_manage', false, 'can_ask', false, 'open_mine', 0, 'questions', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', q.id,
           'question', q.question,
           'answer', q.answer,
           'answered_at', q.answered_at,
           'pinned', q.pinned,
           'hidden', q.hidden,
           'created_at', q.created_at,
           'mine', v_me IS NOT NULL AND q.asked_by = v_me,
           'asker_name', CASE WHEN v_manage THEN p.full_name END
         ) ORDER BY q.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
      SELECT * FROM public.tournament_questions q
       WHERE q.tournament_id = p_tournament_id
         AND q.withdrawn_at IS NULL
         AND (v_manage
              OR (q.pinned AND NOT q.hidden AND q.answer IS NOT NULL)
              OR (v_me IS NOT NULL AND q.asked_by = v_me))
       ORDER BY q.created_at DESC
       LIMIT 300
    ) q
    LEFT JOIN public.players p ON p.id = q.asked_by;

  IF v_me IS NOT NULL THEN
    SELECT count(*) INTO v_open
      FROM public.tournament_questions
     WHERE tournament_id = p_tournament_id AND asked_by = v_me
       AND answer IS NULL AND NOT hidden AND withdrawn_at IS NULL;
  END IF;

  RETURN jsonb_build_object(
    'can_manage', v_manage,
    'can_ask', v_me IS NOT NULL AND v_status IN ('upcoming', 'active'),
    'open_mine', v_open,
    'questions', v_rows);
END;
$function$;

-- ---------- grants ----------
-- Supabase grants EXECUTE on new functions to anon and authenticated by
-- default; close everything, then open what the client calls.
REVOKE ALL ON FUNCTION public.tournament_info_clean(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tournament_member_alert(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tournament_manager_player_ids(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_tournament_info(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ask_tournament_question(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.answer_tournament_question(uuid, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_tournament_question_state(uuid, boolean, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.withdraw_tournament_question(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_tournament_questions(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.tournament_info_clean(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.tournament_member_alert(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.tournament_manager_player_ids(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_tournament_info(uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ask_tournament_question(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.answer_tournament_question(uuid, text, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_tournament_question_state(uuid, boolean, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.withdraw_tournament_question(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_tournament_questions(uuid) TO anon, authenticated, service_role;

COMMIT;
