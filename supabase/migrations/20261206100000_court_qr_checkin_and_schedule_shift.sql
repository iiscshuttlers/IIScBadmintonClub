-- Court QR check-in and "running late" schedule shifts.
--
-- 1. Court QR codes. Each court gets a printed QR code that opens
--    /tournaments/<id>/court/<court>. Scanning it (phone camera, app or
--    website) checks the player in and records which court they are standing
--    at: tournament_checkins gains at_court / at_court_since. The app shows
--    "At Court 3" to officials and prefers that court when it suggests where
--    a ready match should go. Nothing is read from the phone: the court comes
--    from the code the player chose to scan, as with the "I'm here" tap.
--    A stale value is ignored by the app: it counts only while the player is
--    checked in, not on a break, and since their last match ended.
--
-- 2. shift_tournament_schedule(tournament, minutes, court): moves every match
--    on a court (or on every court) that has not started yet, scheduled from
--    today on, by the given minutes (-240 to 240, not 0). Rows move one at a
--    time, latest first when pushing back and earliest first when pulling
--    forward, so the court-overlap trigger never sees two matches in one slot
--    mid-shift. Each moved match alerts its players and followers through the
--    existing schedule-change alert. Managers (admins, creator, ORGANIZER
--    officials) and club umpires only: the same people the match write
--    policies allow.
--
-- Rollback: supabase/rollbacks/20261206100000_court_qr_checkin_and_schedule_shift.rollback.sql

BEGIN;

-- ---------- 1. court check-in ----------
ALTER TABLE public.tournament_checkins
  ADD COLUMN IF NOT EXISTS at_court text,
  ADD COLUMN IF NOT EXISTS at_court_since timestamptz;

COMMENT ON COLUMN public.tournament_checkins.at_court IS
  'Court key (public.court_key) of the court QR code the player last scanned. No location data.';

CREATE OR REPLACE FUNCTION public.tournament_court_checkin(
  p_tournament_id uuid,
  p_player_id uuid,
  p_court text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_court text := public.court_key(p_court);
  v_row public.tournament_checkins%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to check in' USING ERRCODE = '42501';
  END IF;
  IF v_court IS NULL OR length(v_court) > 20 THEN
    RAISE EXCEPTION 'This court code is not valid' USING ERRCODE = '22023';
  END IF;

  -- Policies (tc_self_insert / tc_self_update / tc_official_write) decide who
  -- may do this: the player themself, or an official for them.
  INSERT INTO public.tournament_checkins AS c (tournament_id, player_id, state, at_court, at_court_since)
  VALUES (p_tournament_id, p_player_id, 'here', v_court, now())
  ON CONFLICT (tournament_id, player_id)
    DO UPDATE SET state = 'here', break_until = NULL, renewed_at = now(),
                  at_court = EXCLUDED.at_court, at_court_since = now()
  RETURNING * INTO v_row;

  IF v_row.player_id IS NULL THEN
    RAISE EXCEPTION 'Check-in is closed for this tournament' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('checked_in', true, 'court', v_court, 'row', to_jsonb(v_row));
END;
$function$;

REVOKE ALL ON FUNCTION public.tournament_court_checkin(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tournament_court_checkin(uuid, uuid, text) TO authenticated, service_role;

-- ---------- 2. running late ----------
CREATE OR REPLACE FUNCTION public.shift_tournament_schedule(
  p_tournament_id uuid,
  p_minutes integer,
  p_court text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_court text := CASE WHEN NULLIF(btrim(p_court), '') IS NULL THEN NULL ELSE public.court_key(p_court) END;
  v_from timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'Asia/Kolkata';
  v_step interval := make_interval(mins => p_minutes);
  v_ids uuid[];
  v_id uuid;
  v_moved integer := 0;
  v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_tournament_manager(p_tournament_id) OR public.is_admin_or_umpire()) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers can move its schedule' USING ERRCODE = '42501';
  END IF;
  IF p_minutes IS NULL OR p_minutes = 0 OR p_minutes < -240 OR p_minutes > 240 THEN
    RAISE EXCEPTION 'Move by 1 to 240 minutes' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(btrim(p_court), '') IS NOT NULL AND v_court IS NULL THEN
    RAISE EXCEPTION 'Unknown court %', p_court USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(m.id ORDER BY
           CASE WHEN p_minutes > 0 THEN -extract(epoch FROM m.scheduled_at) ELSE extract(epoch FROM m.scheduled_at) END,
           m.id), ARRAY[]::uuid[])
    INTO v_ids
    FROM public.tournament_matches m
   WHERE m.tournament_id = p_tournament_id
     AND m.status IN ('scheduled', 'pending')
     AND m.started_at IS NULL
     AND m.scheduled_at IS NOT NULL
     AND m.scheduled_at >= v_from
     AND (v_court IS NULL OR public.court_key(m.court_number) = v_court);

  FOREACH v_id IN ARRAY v_ids LOOP
    UPDATE public.tournament_matches
       SET scheduled_at = scheduled_at + v_step
     WHERE id = v_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_moved := v_moved + v_n;
  END LOOP;

  RETURN jsonb_build_object('moved', v_moved, 'minutes', p_minutes, 'court', v_court);
END;
$function$;

REVOKE ALL ON FUNCTION public.shift_tournament_schedule(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shift_tournament_schedule(uuid, integer, text) TO authenticated, service_role;

COMMIT;
