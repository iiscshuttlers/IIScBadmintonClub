-- "Report a wrong score" on finished tournament matches.
--
-- Any signed-in member with a player profile can flag a finished match
-- (completed or walkover) with a short note. The tournament's creator,
-- organisers and referees are told in-app and by push; they fix the result
-- with the existing correction tools and then mark the report fixed, or
-- dismiss it. The reporter hears back either way.
--
-- Limits: one open report per person per match, at most 5 open reports per
-- person overall, and only for tournaments that are not draft or trashed.
-- Reads go through get_match_score_reports / list_open_score_reports.
--
-- Depends on can_decide_match_reschedule() from 20261215100000 (same
-- audience: managers and referees) and reschedule_notify / _officials /
-- _match_label from that migration.
--
-- Rollback: supabase/rollbacks/20261215110000_match_score_reports.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.match_score_reports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id        uuid NOT NULL REFERENCES public.tournament_matches(id) ON DELETE CASCADE,
  tournament_id   uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  reported_by     uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  -- The score as the reporter saw it, so a later fix is visible.
  score_seen      text,
  note            text NOT NULL CHECK (char_length(btrim(note)) BETWEEN 5 AND 500),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixed', 'dismissed')),
  resolved_by     uuid,
  resolved_at     timestamptz,
  resolution_note text CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 300),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS match_score_reports_one_open
  ON public.match_score_reports (match_id, reported_by) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS match_score_reports_tournament_idx
  ON public.match_score_reports (tournament_id, status);

ALTER TABLE public.match_score_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_score_reports FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.match_score_reports TO service_role;

CREATE OR REPLACE FUNCTION public.score_report_json(p_r public.match_score_reports)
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
    'reported_by', p_r.reported_by,
    'reporter_name', (SELECT full_name FROM public.players WHERE id = p_r.reported_by),
    'score_seen', p_r.score_seen,
    'note', p_r.note,
    'status', p_r.status,
    'resolution_note', p_r.resolution_note,
    'resolved_at', p_r.resolved_at,
    'created_at', p_r.created_at);
$function$;

CREATE OR REPLACE FUNCTION public.report_match_score(p_match_id uuid, p_player_id uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_m public.tournament_matches%ROWTYPE;
  v_t public.tournaments%ROWTYPE;
  v_id uuid;
  v_open integer;
  v_name text;
  v_who uuid;
  v_note text := btrim(COALESCE(p_note, ''));
BEGIN
  IF auth.uid() IS NULL OR p_player_id IS NULL OR NOT public.is_my_player_id(p_player_id) THEN
    RAISE EXCEPTION 'Sign in to report a score' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'Say what looks wrong (5 to 500 characters)' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_m FROM public.tournament_matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_t FROM public.tournaments WHERE id = v_m.tournament_id;
  IF v_t.status IN ('draft', 'deleted') THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF lower(COALESCE(v_m.status, '')) NOT IN ('completed', 'finished', 'walkover') THEN
    RAISE EXCEPTION 'Only a finished match can be reported' USING ERRCODE = '55000';
  END IF;
  SELECT count(*) INTO v_open FROM public.match_score_reports WHERE reported_by = p_player_id AND status = 'open';
  IF v_open >= 5 THEN
    RAISE EXCEPTION 'You already have 5 reports waiting; the organisers will get to them' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.match_score_reports (match_id, tournament_id, reported_by, score_seen, note)
  VALUES (p_match_id, v_m.tournament_id, p_player_id, v_m.score, v_note)
  ON CONFLICT (match_id, reported_by) WHERE status = 'open' DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN jsonb_build_object('reported', true, 'already', true);
  END IF;

  SELECT full_name INTO v_name FROM public.players WHERE id = p_player_id;
  FOR v_who IN SELECT public.reschedule_officials(v_m.tournament_id) LOOP
    PERFORM public.reschedule_notify(v_who, 'Score reported as wrong',
      format('%s says the score of %s (%s) looks wrong: %s', COALESCE(v_name, 'A player'),
             public.reschedule_match_label(v_m), COALESCE(NULLIF(v_m.score, ''), 'no score'), v_note),
      format('/tournaments/%s/matches/%s', v_m.tournament_id, p_match_id));
  END LOOP;
  RETURN jsonb_build_object('reported', true, 'id', v_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_match_score_report(p_report_id uuid, p_fixed boolean, p_note text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_r public.match_score_reports%ROWTYPE;
  v_m public.tournament_matches%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  SELECT * INTO v_r FROM public.match_score_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_decide_match_reschedule(v_r.tournament_id) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers and referees can close a report' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN
    RAISE EXCEPTION 'Keep the note under 300 characters' USING ERRCODE = '22023';
  END IF;
  IF v_r.status <> 'open' THEN
    RETURN;
  END IF;
  UPDATE public.match_score_reports
     SET status = CASE WHEN p_fixed THEN 'fixed' ELSE 'dismissed' END,
         resolved_by = auth.uid(), resolved_at = now(), resolution_note = v_note
   WHERE id = p_report_id;
  SELECT * INTO v_m FROM public.tournament_matches WHERE id = v_r.match_id;
  PERFORM public.reschedule_notify(v_r.reported_by,
    CASE WHEN p_fixed THEN 'Score corrected' ELSE 'Score checked' END,
    CASE WHEN p_fixed
         THEN format('Thanks: the score of %s is now %s.%s', public.reschedule_match_label(v_m),
                     COALESCE(NULLIF(v_m.score, ''), 'updated'), CASE WHEN v_note IS NULL THEN '' ELSE ' ' || v_note END)
         ELSE format('The organisers checked %s and kept the score as %s.%s', public.reschedule_match_label(v_m),
                     COALESCE(NULLIF(v_m.score, ''), 'it is'), CASE WHEN v_note IS NULL THEN '' ELSE ' ' || v_note END) END,
    format('/tournaments/%s/matches/%s', v_r.tournament_id, v_r.match_id));
END;
$function$;

-- The match page: my own reports on this match, and every open one for officials.
CREATE OR REPLACE FUNCTION public.get_match_score_reports(p_match_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_t uuid;
  v_resolve boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('can_resolve', false, 'reports', '[]'::jsonb);
  END IF;
  SELECT tournament_id INTO v_t FROM public.tournament_matches WHERE id = p_match_id;
  IF v_t IS NULL THEN
    RETURN jsonb_build_object('can_resolve', false, 'reports', '[]'::jsonb);
  END IF;
  v_resolve := public.can_decide_match_reschedule(v_t);
  RETURN jsonb_build_object(
    'can_resolve', v_resolve,
    'reports', COALESCE((
      SELECT jsonb_agg(public.score_report_json(r) ORDER BY r.created_at DESC)
        FROM public.match_score_reports r
       WHERE r.match_id = p_match_id
         AND ((v_resolve AND (r.status = 'open' OR r.resolved_at > now() - interval '14 days'))
              OR public.is_my_player_id(r.reported_by))), '[]'::jsonb));
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_open_score_reports(p_tournament_id uuid)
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
    SELECT jsonb_agg(public.score_report_json(r)
                     || jsonb_build_object('match_label', public.reschedule_match_label(m), 'match_code', m.match_code,
                                           'score_now', m.score)
                     ORDER BY r.created_at)
      FROM public.match_score_reports r
      JOIN public.tournament_matches m ON m.id = r.match_id
     WHERE r.tournament_id = p_tournament_id AND r.status = 'open'), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.score_report_json(public.match_score_reports) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.report_match_score(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_match_score_report(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_match_score_reports(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_open_score_reports(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_match_score(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_match_score_report(uuid, boolean, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_match_score_reports(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_open_score_reports(uuid) TO authenticated, service_role;

COMMIT;
