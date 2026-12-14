-- Officials match day (14 Dec 2026).
--
-- Makes the server agree with who actually runs a tournament day:
-- * Reuses is_tournament_official(t_id, p_role) (admins, creator, officials).
-- * can_umpire_match(): also club umpires, organisers and the creator, so
--   walkovers, corrections and call-to-court work for them.
-- * Scorer handover: transfer_match_scorer() (current scorer, referee,
--   organiser or admin) and request_live_match_takeover(); the single-scorer
--   trigger lets a transfer through.
-- * upsert_live_match_by_id(): organisers may score, and the running score is
--   mirrored onto the match row (the client's direct UPDATE was filtered to
--   0 rows by RLS for tournament officials).
-- * remove_live_match_by_id(): only people who could score the match (or its
--   own friendly scorer) can clear it.
-- * Team-tie lineup RPCs accept tournament officials (referees, umpires).
-- * undo_tournament_match(): organisers too, walkovers too, and the match goes
--   back to scheduled (in_progress tripped the single-scorer trigger).
-- * archive_tournament(): organisers too.
-- * transition_tournament_lifecycle(): organisers and admins only (any official
--   could go live before), and going live keeps the organiser's player-list
--   choice.
-- * protect_player_sensitive_columns(): only a master admin can change a role.
-- * Officials get an in-app notification and a push when they are added.
BEGIN;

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

CREATE OR REPLACE FUNCTION public.enforce_single_active_tournament_scorer()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_active boolean := NEW.status IN ('in_progress', 'playing', 'ready', 'warming_up', 'paused');
BEGIN
  IF NOT v_active OR v_actor IS NULL
     OR COALESCE(current_setting('app.scorer_transfer', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  IF NEW.umpired_by IS NULL THEN
    NEW.umpired_by := v_actor;
  ELSIF NEW.umpired_by <> v_actor THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'scorer_locked: this match already has another active scorer';
  END IF;

  IF OLD.status IN ('in_progress', 'playing', 'ready', 'warming_up', 'paused')
    AND OLD.umpired_by IS NOT NULL
    AND NEW.umpired_by IS DISTINCT FROM OLD.umpired_by THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'scorer_transfer_requires_review: an active scorer cannot be replaced by a direct edit';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_live_match_by_id(p_match_id text, match_state jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_is_friendly boolean := COALESCE((match_state->>'isFriendly')::boolean, true);
  v_match_id uuid;
  v_match public.tournament_matches%ROWTYPE;
  v_authorized boolean := false;
  v_points jsonb;
  v_score text;
  v_sets text[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required';
  END IF;

  IF NOT v_is_friendly THEN
    BEGIN
      v_match_id := p_match_id::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid tournament match identifier';
    END;

    SELECT * INTO v_match
    FROM public.tournament_matches
    WHERE id = v_match_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Tournament match not found';
    END IF;

    IF v_match.status NOT IN ('in_progress', 'playing', 'ready', 'warming_up', 'paused') THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'match_not_live: start the match before publishing live scores';
    END IF;

    SELECT (
      EXISTS (
        SELECT 1 FROM public.players
        WHERE id = auth.uid() AND role IN ('admin', 'master_admin', 'umpire')
      )
      OR EXISTS (
        SELECT 1 FROM public.tournament_officials
        WHERE tournament_id = v_match.tournament_id AND user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.umpire_assignments assignment
        WHERE assignment.user_id = auth.uid()
          AND assignment.tournament_match_id = v_match.id
      )
      OR public.is_tournament_manager(v_match.tournament_id)
    ) INTO v_authorized;

    IF NOT v_authorized THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Not authorized to score this tournament match';
    END IF;

    IF v_match.umpired_by IS NULL THEN
      UPDATE public.tournament_matches
      SET umpired_by = auth.uid()
      WHERE id = v_match.id;
    ELSIF v_match.umpired_by <> auth.uid() THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'scorer_locked: this match already has another active scorer';
    END IF;

    -- Point log (plan item 6). Never allowed to break live scoring.
    IF match_state ? 'pointLog' THEN
      BEGIN
        v_points := public.compact_point_log(match_state->'pointLog');
        INSERT INTO public.tournament_match_point_logs AS l (match_id, points, point_count, recorded_by)
        VALUES (v_match.id, v_points, jsonb_array_length(v_points), auth.uid())
        ON CONFLICT (match_id) DO UPDATE
          SET points      = EXCLUDED.points,
              point_count = EXCLUDED.point_count,
              recorded_by = EXCLUDED.recorded_by,
              revision    = l.revision + 1,
              updated_at  = now()
          WHERE NOT l.final AND l.points IS DISTINCT FROM EXCLUDED.points;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'point log not stored for %: %', v_match.id, SQLERRM;
      END;
    END IF;

    -- Mirror the running score onto the match row, so lists, the referee
    -- desk and resume-after-reload see it. Never allowed to break scoring.
    IF jsonb_typeof(match_state->'t1') = 'object' AND jsonb_typeof(match_state->'t2') = 'object' THEN
      BEGIN
        v_score := COALESCE(match_state->'t1'->>'score', '0') || '-' || COALESCE(match_state->'t2'->>'score', '0');
        v_sets := ARRAY(
          SELECT jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(match_state->'setsHistory') = 'array'
                 THEN match_state->'setsHistory' ELSE '[]'::jsonb END));
        IF v_score <> '0-0' THEN
          v_sets := v_sets || v_score;
        END IF;
        UPDATE public.tournament_matches
           SET score = v_score,
               sets_history = v_sets
         WHERE id = v_match.id
           AND (score IS DISTINCT FROM v_score OR sets_history IS DISTINCT FROM v_sets);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'running score not mirrored for %: %', v_match.id, SQLERRM;
      END;
    END IF;
  END IF;

  INSERT INTO public.site_data (key, value)
  VALUES ('live_matches', jsonb_build_object(p_match_id, match_state))
  ON CONFLICT (key) DO UPDATE
  SET value = public.site_data.value || jsonb_build_object(p_match_id, match_state);
END;
$function$;

-- Hand a live (or assigned) match to another official, or release it (p_to NULL).
CREATE OR REPLACE FUNCTION public.transfer_match_scorer(p_match_id uuid, p_to uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_match public.tournament_matches%ROWTYPE;
  v_name text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required';
  END IF;

  SELECT * INTO v_match FROM public.tournament_matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Tournament match not found';
  END IF;

  IF NOT (
    v_match.umpired_by = auth.uid()
    OR public.is_tournament_manager(v_match.tournament_id)
    OR public.is_tournament_official(v_match.tournament_id, 'REFEREE')
    OR public.is_admin_or_master()
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'not_allowed: only the current scorer, the referee or an organiser can hand this match over';
  END IF;

  IF p_to IS NOT NULL AND NOT public.can_umpire_match(p_match_id, p_to) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'not_an_official: that person is not an official of this tournament';
  END IF;

  IF v_match.status IN ('completed', 'walkover', 'cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'match_decided: this match already has a result';
  END IF;

  PERFORM set_config('app.scorer_transfer', 'on', true);
  UPDATE public.tournament_matches SET umpired_by = p_to WHERE id = p_match_id;
  PERFORM set_config('app.scorer_transfer', '', true);

  SELECT full_name INTO v_name FROM public.players WHERE id = p_to;

  -- Keep the live snapshot in step: new scorer, no pending request.
  UPDATE public.site_data
     SET value = jsonb_set(
           value,
           ARRAY[p_match_id::text],
           ((value -> p_match_id::text) - 'takeoverRequest')
             || jsonb_build_object('umpireId', p_to, 'umpireName', v_name))
   WHERE key = 'live_matches'
     AND value ? p_match_id::text;

  RETURN jsonb_build_object('match_id', p_match_id, 'scorer', p_to, 'scorer_name', v_name);
END;
$function$;
REVOKE ALL ON FUNCTION public.transfer_match_scorer(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_match_scorer(uuid, uuid) TO authenticated, service_role;

-- Ask the current scorer to hand a live match over. Written into the live
-- snapshot in one statement (the client used to rewrite the whole registry).
CREATE OR REPLACE FUNCTION public.request_live_match_takeover(p_match_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_name text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required';
  END IF;
  IF NOT public.can_umpire_match(p_match_id, auth.uid()) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'not_an_official: only officials of this tournament can take over scoring';
  END IF;

  SELECT full_name INTO v_name FROM public.players WHERE id = auth.uid();

  UPDATE public.site_data
     SET value = jsonb_set(
           value,
           ARRAY[p_match_id::text, 'takeoverRequest'],
           jsonb_build_object(
             'requesterId', auth.uid(),
             'requesterName', COALESCE(v_name, 'An official'),
             'status', 'pending',
             'requestedAt', (extract(epoch FROM now()) * 1000)::bigint))
   WHERE key = 'live_matches'
     AND value ? p_match_id::text;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'match_not_live: this match is not being scored right now';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.request_live_match_takeover(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_live_match_takeover(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.remove_live_match_by_id(p_match_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_entry jsonb;
  v_uuid uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: You must be logged in.';
  END IF;

  SELECT value -> p_match_id INTO v_entry FROM public.site_data WHERE key = 'live_matches';
  IF v_entry IS NULL THEN
    RETURN; -- nothing to clear
  END IF;

  BEGIN
    v_uuid := p_match_id::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    v_uuid := NULL;
  END;

  -- Its own scorer, club admins/umpires, or anyone who could score the match.
  IF NOT (
    v_entry->>'umpireId' = auth.uid()::text
    OR public.is_admin_or_umpire()
    OR (v_uuid IS NOT NULL AND public.can_umpire_match(v_uuid, auth.uid()))
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Not allowed to end this live match';
  END IF;

  UPDATE public.site_data
  SET value = value - p_match_id
  WHERE key = 'live_matches';
END;
$function$;

CREATE OR REPLACE FUNCTION public.reveal_tie_lineup(p_tie_id uuid, p_rubber_order integer DEFAULT NULL::integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_tie tournament_ties%ROWTYPE;
    v_rubber record;
    v_lineup_a record;
    v_lineup_b record;
    v_is_doubles boolean;
    v_official_name text;
BEGIN
    -- Check authority: Umpire, Referee, Tournament Manager, or Admin
    SELECT * INTO v_tie FROM tournament_ties WHERE id = p_tie_id;
    IF NOT (is_admin_or_umpire() OR is_tournament_manager(v_tie.tournament_id) OR public.is_tournament_official(v_tie.tournament_id)) THEN
        RAISE EXCEPTION 'Unauthorized: Only Umpires, Referees and Admins can reveal lineups.';
    END IF;

    SELECT full_name INTO v_official_name FROM players WHERE id = auth.uid();

    -- Mark tie_lineups as revealed
    UPDATE tie_lineups
    SET is_revealed = true,
        revealed_at = now(),
        revealed_by = auth.uid()
    WHERE tie_id = p_tie_id
    AND (p_rubber_order IS NULL OR rubber_order = p_rubber_order);

    -- Populate tournament_matches with revealed player IDs
    FOR v_rubber IN
        SELECT id, rubber_order, category
        FROM tournament_matches
        WHERE tie_id = p_tie_id
        AND (p_rubber_order IS NULL OR rubber_order = p_rubber_order)
    LOOP
        v_is_doubles := v_rubber.category LIKE '%D%' OR v_rubber.category LIKE '%Doubles%';

        -- Fetch side A
        SELECT player1_id, player2_id INTO v_lineup_a
        FROM tie_lineups
        WHERE tie_id = p_tie_id AND side = 'A' AND rubber_order = v_rubber.rubber_order;

        -- Fetch side B
        SELECT player1_id, player2_id INTO v_lineup_b
        FROM tie_lineups
        WHERE tie_id = p_tie_id AND side = 'B' AND rubber_order = v_rubber.rubber_order;

        IF v_is_doubles THEN
            UPDATE tournament_matches
            SET player1_id = v_lineup_a.player1_id,
                player3_id = v_lineup_a.player2_id,
                player2_id = v_lineup_b.player1_id,
                player4_id = v_lineup_b.player2_id,
                revealed_at = now(),
                revealed_by = auth.uid()
            WHERE id = v_rubber.id;
        ELSE
            UPDATE tournament_matches
            SET player1_id = v_lineup_a.player1_id,
                player2_id = v_lineup_b.player1_id,
                revealed_at = now(),
                revealed_by = auth.uid()
            WHERE id = v_rubber.id;
        END IF;

        -- Log audit entry
        INSERT INTO tie_lineup_audits (
            tie_id,
            rubber_order,
            action_type,
            referee_id,
            authorized_by,
            both_captains_agreed,
            reason
        ) VALUES (
            p_tie_id,
            v_rubber.rubber_order,
            'REVEALED',
            auth.uid(),
            auth.uid(),
            true,
            'Revealed by Match Official ' || COALESCE(v_official_name, 'Staff')
        );
    END LOOP;

    -- Ensure tie state transitions to IN_PROGRESS
    UPDATE tournament_ties
    SET state = 'IN_PROGRESS', updated_at = now()
    WHERE id = p_tie_id AND state IN ('SCHEDULED', 'AWAITING_LINEUPS', 'AWAITING_REVEAL');

    RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_tie_playing_order(p_tie_id uuid, p_playing_orders jsonb, p_reason text DEFAULT 'Playing order confirmed by match official'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_tie tournament_ties%ROWTYPE;
    v_item jsonb;
    v_rubber_order int;
    v_playing_order int;
    v_official_name text;
BEGIN
    SELECT * INTO v_tie FROM tournament_ties WHERE id = p_tie_id;
    IF NOT (is_admin_or_master() OR is_tournament_manager(v_tie.tournament_id) OR public.is_tournament_official(v_tie.tournament_id) OR EXISTS (
        SELECT 1 FROM players WHERE id = auth.uid() AND role IN ('umpire', 'admin', 'master_admin')
    )) THEN
        RAISE EXCEPTION 'Unauthorized: Only Umpires, Referees and Admins can set playing order.';
    END IF;

    SELECT full_name INTO v_official_name FROM players WHERE id = auth.uid();

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_playing_orders) LOOP
        v_rubber_order := (v_item->>'rubber_order')::int;
        v_playing_order := (v_item->>'playing_order')::int;

        UPDATE tournament_matches
        SET playing_order = v_playing_order
        WHERE tie_id = p_tie_id AND rubber_order = v_rubber_order;
    END LOOP;

    -- Log audit
    INSERT INTO tie_lineup_audits (
        tie_id,
        action_type,
        referee_id,
        authorized_by,
        both_captains_agreed,
        reason
    ) VALUES (
        p_tie_id,
        'ORDER_CHANGED',
        auth.uid(),
        auth.uid(),
        true,
        COALESCE(p_reason, 'Playing order arbitrated/confirmed by ' || COALESCE(v_official_name, 'Official'))
    );

    RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.emergency_modify_lineup(p_tie_id uuid, p_side text, p_rubber_order integer, p_pos integer, p_new_player_id uuid, p_reason text, p_both_captains_agreed boolean DEFAULT true)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_tie tournament_ties%ROWTYPE;
    v_old_player_id uuid;
    v_rubber record;
    v_is_doubles boolean;
    v_official_name text;
BEGIN
    SELECT * INTO v_tie FROM tournament_ties WHERE id = p_tie_id;
    IF NOT (is_admin_or_master() OR is_tournament_manager(v_tie.tournament_id) OR public.is_tournament_official(v_tie.tournament_id) OR EXISTS (
        SELECT 1 FROM players WHERE id = auth.uid() AND role IN ('umpire', 'admin', 'master_admin')
    )) THEN
        RAISE EXCEPTION 'Unauthorized: Only Umpires, Referees and Admins can perform emergency modifications.';
    END IF;

    -- Strict validation: both captains must agree!
    IF p_both_captains_agreed IS NOT TRUE THEN
        RAISE EXCEPTION 'Both captains must agree before an emergency player substitution can be authorized.';
    END IF;

    IF p_reason IS NULL OR trim(p_reason) = '' THEN
        RAISE EXCEPTION 'A valid reason is required for emergency modifications.';
    END IF;

    SELECT full_name INTO v_official_name FROM players WHERE id = auth.uid();

    -- Get old player ID from tie_lineups
    IF p_pos = 1 THEN
        SELECT player1_id INTO v_old_player_id FROM tie_lineups WHERE tie_id = p_tie_id AND side = p_side AND rubber_order = p_rubber_order;
        UPDATE tie_lineups SET player1_id = p_new_player_id, updated_at = now() WHERE tie_id = p_tie_id AND side = p_side AND rubber_order = p_rubber_order;
    ELSE
        SELECT player2_id INTO v_old_player_id FROM tie_lineups WHERE tie_id = p_tie_id AND side = p_side AND rubber_order = p_rubber_order;
        UPDATE tie_lineups SET player2_id = p_new_player_id, updated_at = now() WHERE tie_id = p_tie_id AND side = p_side AND rubber_order = p_rubber_order;
    END IF;

    -- If rubber was already populated in tournament_matches, sync it immediately
    SELECT * INTO v_rubber FROM tournament_matches WHERE tie_id = p_tie_id AND rubber_order = p_rubber_order;
    IF FOUND THEN
        v_is_doubles := v_rubber.category LIKE '%D%' OR v_rubber.category LIKE '%Doubles%';
        IF p_side = 'A' THEN
            IF p_pos = 1 THEN
                UPDATE tournament_matches SET player1_id = p_new_player_id WHERE id = v_rubber.id;
            ELSE
                UPDATE tournament_matches SET player3_id = p_new_player_id WHERE id = v_rubber.id;
            END IF;
        ELSE
            IF p_pos = 1 THEN
                UPDATE tournament_matches SET player2_id = p_new_player_id WHERE id = v_rubber.id;
            ELSE
                UPDATE tournament_matches SET player4_id = p_new_player_id WHERE id = v_rubber.id;
            END IF;
        END IF;
    END IF;

    -- Immutable audit log
    INSERT INTO tie_lineup_audits (
        tie_id, 
        rubber_order, 
        action_type, 
        original_player_id, 
        replacement_player_id, 
        referee_id, 
        authorized_by,
        both_captains_agreed,
        reason
    ) VALUES (
        p_tie_id, 
        p_rubber_order, 
        'PLAYER_SUBSTITUTED', 
        v_old_player_id, 
        p_new_player_id, 
        auth.uid(), 
        auth.uid(),
        true,
        'Authorized by ' || COALESCE(v_official_name, 'Official') || ' (Both captains agreed: ' || p_reason || ')'
    );

    RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.emergency_modify_lineup(p_tie_id uuid, p_side text, p_rubber_order integer, p_pos integer, p_new_player_id uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_tie tournament_ties%ROWTYPE;
    v_old_player_id uuid;
    v_rubber record;
    v_is_doubles boolean;
BEGIN
    SELECT * INTO v_tie FROM tournament_ties WHERE id = p_tie_id;
    IF NOT (is_admin_or_master() OR is_tournament_manager(v_tie.tournament_id) OR public.is_tournament_official(v_tie.tournament_id) OR EXISTS (
        SELECT 1 FROM players WHERE id = auth.uid() AND role IN ('umpire', 'admin', 'master_admin')
    )) THEN
        RAISE EXCEPTION 'Unauthorized: Only Umpires and Admins can perform emergency modifications.';
    END IF;

    IF p_reason IS NULL OR trim(p_reason) = '' THEN
        RAISE EXCEPTION 'A valid reason is required for emergency modifications.';
    END IF;

    -- Get old player ID from tie_lineups
    IF p_pos = 1 THEN
        SELECT player1_id INTO v_old_player_id FROM tie_lineups WHERE tie_id = p_tie_id AND side = p_side AND rubber_order = p_rubber_order;
        UPDATE tie_lineups SET player1_id = p_new_player_id, updated_at = now() WHERE tie_id = p_tie_id AND side = p_side AND rubber_order = p_rubber_order;
    ELSE
        SELECT player2_id INTO v_old_player_id FROM tie_lineups WHERE tie_id = p_tie_id AND side = p_side AND rubber_order = p_rubber_order;
        UPDATE tie_lineups SET player2_id = p_new_player_id, updated_at = now() WHERE tie_id = p_tie_id AND side = p_side AND rubber_order = p_rubber_order;
    END IF;

    -- If rubber was already populated in tournament_matches, sync it immediately
    SELECT * INTO v_rubber FROM tournament_matches WHERE tie_id = p_tie_id AND rubber_order = p_rubber_order;
    IF FOUND THEN
        v_is_doubles := v_rubber.category LIKE '%D%' OR v_rubber.category LIKE '%Doubles%';
        IF p_side = 'A' THEN
            IF p_pos = 1 THEN
                UPDATE tournament_matches SET player1_id = p_new_player_id WHERE id = v_rubber.id;
            ELSE
                UPDATE tournament_matches SET player3_id = p_new_player_id WHERE id = v_rubber.id;
            END IF;
        ELSE
            IF p_pos = 1 THEN
                UPDATE tournament_matches SET player2_id = p_new_player_id WHERE id = v_rubber.id;
            ELSE
                UPDATE tournament_matches SET player4_id = p_new_player_id WHERE id = v_rubber.id;
            END IF;
        END IF;
    END IF;

    -- Immutable audit log
    INSERT INTO tie_lineup_audits (
        tie_id, 
        rubber_order, 
        action_type, 
        original_player_id, 
        replacement_player_id, 
        referee_id, 
        reason
    ) VALUES (
        p_tie_id, 
        p_rubber_order, 
        'PLAYER_SUBSTITUTED', 
        v_old_player_id, 
        p_new_player_id, 
        auth.uid(), 
        p_reason
    );

    RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.undo_tournament_match(p_match_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_match tournament_matches%ROWTYPE;
  v_log elo_calculation_logs%ROWTYPE;
  v_next tournament_matches%ROWTYPE;
  v_is_singles BOOLEAN;
  v_is_doubles BOOLEAN;
  v_is_mixed BOOLEAN;
  v_is_authorized BOOLEAN := false;
BEGIN
  -- 1. Check auth / permissions
  IF (auth.jwt()->>'email') IN ('raja79sharma@gmail.com', 'iiscbadmintonclub@gmail.com') THEN
    v_is_authorized := true;
  ELSIF EXISTS (
    SELECT 1 FROM players 
    WHERE (id = auth.uid() OR email = (auth.jwt()->>'email') OR iisc_email = (auth.jwt()->>'email'))
    AND role IN ('admin', 'master_admin')
  ) THEN
    v_is_authorized := true;
  END IF;

  IF NOT v_is_authorized THEN
    -- Organisers of the match's tournament may undo too.
    SELECT public.is_tournament_manager(m.tournament_id) INTO v_is_authorized
      FROM tournament_matches m WHERE m.id = p_match_id;
    v_is_authorized := COALESCE(v_is_authorized, false);
  END IF;

  IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'Unauthorized: only admins and the tournament''s organisers can undo tournament matches';
  END IF;
  
  SELECT * INTO v_match FROM tournament_matches WHERE id = p_match_id;
  IF NOT FOUND THEN RETURN; END IF;
  
  -- Only allow undoing if it is completed
  IF v_match.status NOT IN ('completed', 'walkover') THEN
    RAISE EXCEPTION 'Match has no result to undo.';
  END IF;

  -- 2. Reverse ELO and Matches Played
  FOR v_log IN SELECT * FROM elo_calculation_logs WHERE match_uuid = p_match_id LOOP
    v_is_singles := (v_log.category ILIKE '%Singles%' OR v_log.category IN ('MS','WS','BS','GS','S','SINGLES'));
    v_is_doubles := (v_log.category ILIKE '%Doubles%' OR v_log.category IN ('MD','WD','BD','GD','D','DOUBLES'));
    v_is_mixed   := (v_log.category ILIKE '%Mixed%'   OR v_log.category IN ('XD','MXD','M','MIXED'));
    
    UPDATE players SET
      singles_matches_played = CASE WHEN v_is_singles THEN GREATEST(0, singles_matches_played - 1) ELSE singles_matches_played END,
      doubles_matches_played = CASE WHEN v_is_doubles THEN GREATEST(0, doubles_matches_played - 1) ELSE doubles_matches_played END,
      mixed_matches_played = CASE WHEN v_is_mixed THEN GREATEST(0, mixed_matches_played - 1) ELSE mixed_matches_played END,
      singles_elo = CASE WHEN v_is_singles THEN GREATEST(100, singles_elo - v_log.elo_change) ELSE singles_elo END,
      doubles_elo = CASE WHEN v_is_doubles THEN GREATEST(100, doubles_elo - v_log.elo_change) ELSE doubles_elo END,
      mixed_elo = CASE WHEN v_is_mixed THEN GREATEST(100, mixed_elo - v_log.elo_change) ELSE mixed_elo END,
      tournament_singles_elo = CASE WHEN v_is_singles THEN GREATEST(100, tournament_singles_elo - v_log.elo_change) ELSE tournament_singles_elo END,
      tournament_doubles_elo = CASE WHEN v_is_doubles THEN GREATEST(100, tournament_doubles_elo - v_log.elo_change) ELSE tournament_doubles_elo END,
      tournament_mixed_elo = CASE WHEN v_is_mixed THEN GREATEST(100, tournament_mixed_elo - v_log.elo_change) ELSE tournament_mixed_elo END,
      elo_rating = GREATEST(100, elo_rating - v_log.elo_change),
      tournament_elo = GREATEST(100, tournament_elo - v_log.elo_change)
    WHERE id = v_log.player_id;
  END LOOP;
  
  DELETE FROM elo_calculation_logs WHERE match_uuid = p_match_id;

  -- 3. Revert next matches in bracket
  IF v_match.advances_to_match IS NOT NULL THEN
    SELECT * INTO v_next FROM tournament_matches
    WHERE tournament_id = v_match.tournament_id AND match_code = v_match.advances_to_match;
    
    IF FOUND THEN
      IF v_match.advances_to_position = 1 THEN
        UPDATE tournament_matches
        SET player1_id = NULL, player3_id = NULL, team1_label = 'Winner of ' || v_match.match_code
        WHERE id = v_next.id;
      ELSE
        UPDATE tournament_matches
        SET player2_id = NULL, player4_id = NULL, team2_label = 'Winner of ' || v_match.match_code
        WHERE id = v_next.id;
      END IF;
    END IF;
  END IF;

  IF v_match.advances_to_match_loser IS NOT NULL THEN
    SELECT * INTO v_next FROM tournament_matches
    WHERE tournament_id = v_match.tournament_id AND match_code = v_match.advances_to_match_loser;
    
    IF FOUND THEN
      IF v_match.advances_to_position_loser = 1 THEN
        UPDATE tournament_matches
        SET player1_id = NULL, player3_id = NULL, team1_label = 'Loser of ' || v_match.match_code
        WHERE id = v_next.id;
      ELSE
        UPDATE tournament_matches
        SET player2_id = NULL, player4_id = NULL, team2_label = 'Loser of ' || v_match.match_code
        WHERE id = v_next.id;
      END IF;
    END IF;
  END IF;

  -- 4. Revert Match itself
  UPDATE tournament_matches SET
    winner_side = NULL,
    winner_id = NULL,
    score = NULL,
    sets_history = '{}',
    status = 'scheduled',
    ended_at = NULL,
    result_note = NULL,
    locked = FALSE,
    scored_by = NULL,
    scored_at = NULL
  WHERE id = p_match_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.archive_tournament(p_tournament_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  IF NOT public.is_tournament_manager(p_tournament_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE tournaments
  SET status = 'archived', archived_at = NOW()
  WHERE id = p_tournament_id AND status = 'completed';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament must be in completed status to archive';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.transition_tournament_lifecycle(p_tournament_id uuid, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_report JSONB;
  v_authorized BOOLEAN := false;
  v_user_email TEXT;
  v_elem JSONB;
  v_messages TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required';
  END IF;

  SELECT (
    EXISTS (
      SELECT 1 FROM public.players
      WHERE (id = auth.uid() OR email = (auth.jwt()->>'email'))
        AND role IN ('admin', 'master_admin')
    )
    OR public.is_tournament_manager(p_tournament_id)
  ) INTO v_authorized;

  IF NOT v_authorized THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Not authorized to change tournament lifecycle';
  END IF;

  -- Evaluate the readiness gate for this specific action
  v_report := public.verify_tournament_readiness(p_tournament_id, p_action);

  IF (v_report->>'allowed')::boolean IS FALSE THEN
    FOR v_elem IN SELECT * FROM jsonb_array_elements(v_report->'blockers')
    LOOP
      v_messages := array_append(v_messages, v_elem->>'message');
    END LOOP;

    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = format('Cannot %s tournament: %s', p_action, array_to_string(v_messages, '; '));
  END IF;

  -- Apply lifecycle changes
  IF p_action = 'announce' THEN
    -- Announcing ensures public details are published
    UPDATE public.tournaments
    SET show_participants = COALESCE(show_participants, true)
    WHERE id = p_tournament_id;
  ELSIF p_action = 'publish_draw' THEN
    UPDATE public.tournaments
    SET show_brackets = true,
        show_participants = COALESCE(show_participants, true)
    WHERE id = p_tournament_id;
  ELSIF p_action = 'start_play' THEN
    UPDATE public.tournaments
    SET status = 'active',
        show_brackets = true,
        show_participants = COALESCE(show_participants, true)
    WHERE id = p_tournament_id;
  END IF;

  -- Attributable audit logging
  SELECT email INTO v_user_email FROM auth.users WHERE id = auth.uid();
  IF v_user_email IS NULL THEN
    SELECT email INTO v_user_email FROM public.players WHERE id = auth.uid();
  END IF;

  INSERT INTO public.admin_logs (
    admin_email,
    action,
    details,
    created_at
  ) VALUES (
    COALESCE(v_user_email, 'official'),
    'tournament_lifecycle_transition',
    jsonb_build_object(
      'tournament_id', p_tournament_id,
      'lifecycle_action', p_action,
      'actor_id', auth.uid(),
      'report', v_report
    ),
    now()
  );

  RETURN jsonb_build_object(
    'applied', true,
    'action', p_action,
    'tournament_id', p_tournament_id,
    'report', v_report
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.protect_player_sensitive_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_email TEXT;
BEGIN
  -- If any sensitive columns have been modified
  IF NEW.role IS DISTINCT FROM OLD.role OR
     NEW.is_guest IS DISTINCT FROM OLD.is_guest OR
     NEW.is_approved IS DISTINCT FROM OLD.is_approved OR
     NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
     
     -- Check if current user is an admin or master_admin, or if it's the service role
     IF current_setting('request.jwt.claims', true)::json->>'role' != 'service_role' THEN
       v_email := current_setting('request.jwt.claims', true)::json->>'email';
       
       IF v_email IN ('admin@iisc.ac.in', 'iiscbadmintonclub@gmail.com', 'janmejayraja@iisc.ac.in', 'janmejay@iisc.ac.in', 'raja79sharma@gmail.com') THEN
         -- It's a hardcoded master admin email, allow it!
         NULL;
       ELSIF NEW.role IS DISTINCT FROM OLD.role
             AND NOT EXISTS (SELECT 1 FROM public.players WHERE id = auth.uid() AND role = 'master_admin') THEN
         -- Only a master admin may change anyone's role (set_player_role checks the same).
         -- Admins keep approving, guest and soft-delete changes below.
         NEW.role = OLD.role;
         IF NOT EXISTS (SELECT 1 FROM public.players WHERE id = auth.uid() AND role IN ('admin', 'master_admin')) THEN
           NEW.is_guest = OLD.is_guest;
           NEW.is_approved = OLD.is_approved;
           NEW.deleted_at = OLD.deleted_at;
         END IF;
       ELSIF NOT EXISTS (SELECT 1 FROM public.players WHERE id = auth.uid() AND role IN ('admin', 'master_admin')) THEN
         -- Revert the sensitive changes silently instead of throwing an error,
         -- so standard users can still update their bio/nickname in the same REST call if their client sends the full object.
         NEW.role = OLD.role;
         NEW.is_guest = OLD.is_guest;
         NEW.is_approved = OLD.is_approved;
         NEW.deleted_at = OLD.deleted_at;
       END IF;
     END IF;
  END IF;
  
  RETURN NEW;
END;
$function$;

-- "ret." / "DQ" next to a score: set by the umpire after saving a retirement
-- or disqualification. Not part of the result itself.
ALTER TABLE public.tournament_matches ADD COLUMN IF NOT EXISTS result_note text;
DO $$ BEGIN
  ALTER TABLE public.tournament_matches
    ADD CONSTRAINT tournament_matches_result_note_check
    CHECK (result_note IS NULL OR result_note IN ('retired', 'disqualified'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
COMMENT ON COLUMN public.tournament_matches.result_note IS
  'retired / disqualified when the match ended that way (shown as ret. / DQ next to the score).';

CREATE OR REPLACE FUNCTION public.set_tournament_match_result_note(p_match_id uuid, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required';
  END IF;
  IF p_note IS NOT NULL AND p_note NOT IN ('retired', 'disqualified') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unknown result note';
  END IF;
  IF NOT public.can_umpire_match(p_match_id, auth.uid()) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Not allowed to annotate this match';
  END IF;
  UPDATE public.tournament_matches
     SET result_note = p_note
   WHERE id = p_match_id
     AND status IN ('completed', 'walkover');
END;
$function$;
REVOKE ALL ON FUNCTION public.set_tournament_match_result_note(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_tournament_match_result_note(uuid, text) TO authenticated, service_role;

-- How many of these people would get a push (have a device token). Only a
-- number, and only for admins, club umpires and tournament officials: the
-- message sheet shows it so organisers know who to tell in person.
CREATE OR REPLACE FUNCTION public.count_push_reachable(p_user_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required';
  END IF;
  IF NOT (public.is_admin_or_umpire() OR cardinality(public.my_official_tournament_ids()) > 0) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Only officials can see message reach';
  END IF;
  IF p_user_ids IS NULL OR cardinality(p_user_ids) = 0 THEN
    RETURN 0;
  END IF;
  IF cardinality(p_user_ids) > 5000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Too many recipients';
  END IF;
  RETURN (
    SELECT count(DISTINCT t.user_id)::integer
      FROM public.user_push_tokens t
     WHERE t.user_id = ANY (p_user_ids)
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.count_push_reachable(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.count_push_reachable(uuid[]) TO authenticated, service_role;

-- Tell officials when they are added to a tournament.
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
    INSERT INTO public.notification_queue (player_id, title, body)
    VALUES (NEW.user_id, v_title, v_body);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'official notification failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_tournament_official_added() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_notify_tournament_official_added ON public.tournament_officials;
CREATE TRIGGER trg_notify_tournament_official_added
  AFTER INSERT ON public.tournament_officials
  FOR EACH ROW EXECUTE FUNCTION public.notify_tournament_official_added();

COMMIT;
