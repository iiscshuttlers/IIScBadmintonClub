-- Going live no longer needs matches scheduled, and placeholder slots are
-- not players.
--  * UNSCHEDULED_PLAYABLE_MATCHES moves from blockers to warnings: matches
--    can be put on court as play goes.
--  * A match is playable only when both sides hold an entry: "Winner of …",
--    "Loser of …", TBD and BYE no longer count (they made every future match
--    of a draw "playable" — 121 for the Staff Tournament).
-- Body copied from production on 5 Dec 2026; only those lines changed.
-- Mirrors client/src/lib/tournamentReadiness.ts.

CREATE OR REPLACE FUNCTION public.verify_tournament_readiness(p_tournament_id uuid, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tour public.tournaments%ROWTYPE;
  v_is_team BOOLEAN := false;
  v_blockers JSONB[] := ARRAY[]::JSONB[];
  v_warnings JSONB[] := ARRAY[]::JSONB[];
  v_entrant_count INTEGER := 0;
  v_unresolved_pairs UUID[] := ARRAY[]::UUID[];
  v_fixture_count INTEGER := 0;
  v_invalid_scoring UUID[] := ARRAY[]::UUID[];
  v_playable_matches UUID[] := ARRAY[]::UUID[];
  v_unscheduled_matches UUID[] := ARRAY[]::UUID[];
  v_conflict_matches UUID[] := ARRAY[]::UUID[];
  v_unofficials_count INTEGER := 0;
  v_unresolved_count INTEGER := 0;
  v_invalid_scoring_count INTEGER := 0;
  v_unscheduled_count INTEGER := 0;
  v_blackout_count INTEGER := 0;
  v_blackout_period JSONB;
BEGIN
  IF p_action NOT IN ('announce', 'publish_draw', 'start_play') THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = format('Invalid lifecycle action: %s. Expected announce, publish_draw, or start_play.', p_action);
  END IF;

  SELECT * INTO v_tour
  FROM public.tournaments
  WHERE id = p_tournament_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Tournament not found';
  END IF;

  v_is_team := (v_tour.format_family = 'TEAM' OR v_tour.tournament_type = 'team');

  -- ==========================================
  -- STAGE 1: ANNOUNCE (Event Info & Details)
  -- ==========================================
  IF NULLIF(BTRIM(v_tour.name), '') IS NULL THEN
    v_blockers := array_append(v_blockers, jsonb_build_object(
      'code', 'MISSING_DETAILS',
      'message', 'Tournament name is required',
      'fix_tab', 'setup'
    ));
  END IF;

  IF v_tour.start_date IS NULL THEN
    v_blockers := array_append(v_blockers, jsonb_build_object(
      'code', 'MISSING_DETAILS',
      'message', 'Tournament start date is required',
      'fix_tab', 'setup'
    ));
  END IF;

  IF NULLIF(BTRIM(v_tour.venue), '') IS NULL THEN
    v_blockers := array_append(v_blockers, jsonb_build_object(
      'code', 'MISSING_DETAILS',
      'message', 'Tournament venue is required',
      'fix_tab', 'setup'
    ));
  END IF;

  -- Announcement Warnings
  IF NULLIF(BTRIM(v_tour.description), '') IS NULL THEN
    v_warnings := array_append(v_warnings, jsonb_build_object(
      'code', 'MISSING_DESCRIPTION',
      'message', 'Tournament description is empty',
      'fix_tab', 'setup'
    ));
  END IF;

  IF NOT v_is_team AND (v_tour.categories IS NULL OR cardinality(v_tour.categories) = 0) THEN
    v_warnings := array_append(v_warnings, jsonb_build_object(
      'code', 'NO_CATEGORIES',
      'message', 'No playing categories selected (MS, WS, MD, WD, XD)',
      'fix_tab', 'setup'
    ));
  END IF;

  -- If only checking 'announce', return early
  IF p_action = 'announce' THEN
    RETURN jsonb_build_object(
      'action', p_action,
      'tournament_id', p_tournament_id,
      'allowed', (cardinality(v_blockers) = 0),
      'blockers', to_jsonb(v_blockers),
      'warnings', to_jsonb(v_warnings)
    );
  END IF;

  -- ==========================================
  -- STAGE 2: PUBLISH DRAW (Brackets & Pairs)
  -- ==========================================
  IF v_is_team THEN
    SELECT COUNT(*) INTO v_entrant_count
    FROM public.tournament_teams
    WHERE tournament_id = p_tournament_id;

    IF v_entrant_count = 0 THEN
      v_blockers := array_append(v_blockers, jsonb_build_object(
        'code', 'EMPTY_ENTRANTS',
        'message', 'Add at least one team before publishing draw',
        'count', 0,
        'fix_tab', 'teams'
      ));
    END IF;

    SELECT COUNT(*) INTO v_fixture_count
    FROM public.tournament_ties
    WHERE tournament_id = p_tournament_id;

    IF v_fixture_count = 0 THEN
      v_blockers := array_append(v_blockers, jsonb_build_object(
        'code', 'NO_FIXTURES',
        'message', 'Generate tournament ties before publishing fixtures',
        'count', 0,
        'fix_tab', 'fixtures'
      ));
    END IF;
  ELSE
    SELECT COUNT(*) INTO v_entrant_count
    FROM public.tournament_participants
    WHERE tournament_id = p_tournament_id;

    IF v_entrant_count = 0 THEN
      v_blockers := array_append(v_blockers, jsonb_build_object(
        'code', 'EMPTY_ENTRANTS',
        'message', 'Add at least one participant before publishing draw',
        'count', 0,
        'fix_tab', 'participants'
      ));
    END IF;

    -- Check unresolved doubles/mixed pairs
    SELECT array_agg(id) INTO v_unresolved_pairs
    FROM public.tournament_participants
    WHERE tournament_id = p_tournament_id
      AND (
        UPPER(category) IN ('MD', 'WD', 'XD')
        OR UPPER(category) LIKE '%DOUBLES%'
        OR UPPER(category) LIKE '%MIXED%'
      )
      AND partner_id IS NULL
      AND COALESCE(display_name, '') NOT LIKE '%&%';

    v_unresolved_count := COALESCE(cardinality(v_unresolved_pairs), 0);
    IF v_unresolved_count > 0 THEN
      v_blockers := array_append(v_blockers, jsonb_build_object(
        'code', 'UNRESOLVED_PAIRS',
        'message', format('Resolve partner assignments for %s doubles/XD entry(ies)', v_unresolved_count),
        'count', v_unresolved_count,
        'entity_ids', to_jsonb(v_unresolved_pairs),
        'fix_tab', 'participants'
      ));
    END IF;

    SELECT COUNT(*) INTO v_fixture_count
    FROM public.tournament_matches
    WHERE tournament_id = p_tournament_id;

    IF v_fixture_count = 0 THEN
      v_blockers := array_append(v_blockers, jsonb_build_object(
        'code', 'NO_FIXTURES',
        'message', 'Generate tournament bracket / matches before publishing draw',
        'count', 0,
        'fix_tab', 'bracket'
      ));
    END IF;
  END IF;

  -- Check scoring rules on tournament matches
  SELECT array_agg(id) INTO v_invalid_scoring
  FROM public.tournament_matches
  WHERE tournament_id = p_tournament_id
    AND (
      COALESCE(points_to_win, 0) <= 0
      OR COALESCE(best_of_sets, 0) <= 0
      OR MOD(best_of_sets, 2) = 0
      OR (COALESCE(golden_point, 0) <> 0 AND golden_point < points_to_win)
    );

  v_invalid_scoring_count := COALESCE(cardinality(v_invalid_scoring), 0);
  IF v_fixture_count > 0 AND v_invalid_scoring_count > 0 THEN
    v_blockers := array_append(v_blockers, jsonb_build_object(
      'code', 'INVALID_SCORING',
      'message', format('Configure valid scoring rules for %s match(es)', v_invalid_scoring_count),
      'count', v_invalid_scoring_count,
      'entity_ids', to_jsonb(v_invalid_scoring),
      'fix_tab', 'rules'
    ));
  END IF;

  -- If only checking 'publish_draw', return now
  IF p_action = 'publish_draw' THEN
    RETURN jsonb_build_object(
      'action', p_action,
      'tournament_id', p_tournament_id,
      'allowed', (cardinality(v_blockers) = 0),
      'blockers', to_jsonb(v_blockers),
      'warnings', to_jsonb(v_warnings)
    );
  END IF;

  -- ==========================================
  -- STAGE 3: START PLAY (Live Play / Active)
  -- ==========================================
  -- Identify playable matches (both competitors known). A slot that only
  -- points at another match ("Winner of …", "Loser of …"), TBD or BYE holds
  -- nobody yet (client: isPlaceholderLabel in lib/slotLabel.ts).
  SELECT array_agg(id) INTO v_playable_matches
  FROM public.tournament_matches
  WHERE tournament_id = p_tournament_id
    AND (player1_id IS NOT NULL OR (
      NULLIF(BTRIM(team1_label), '') IS NOT NULL
      AND BTRIM(team1_label) !~* '^(tbd|bye)$'
      AND BTRIM(team1_label) !~* '^(winner|loser) of '))
    AND (player2_id IS NOT NULL OR (
      NULLIF(BTRIM(team2_label), '') IS NOT NULL
      AND BTRIM(team2_label) !~* '^(tbd|bye)$'
      AND BTRIM(team2_label) !~* '^(winner|loser) of '))
    AND status NOT IN ('completed', 'walkover', 'cancelled');

  IF COALESCE(cardinality(v_playable_matches), 0) = 0 THEN
    v_blockers := array_append(v_blockers, jsonb_build_object(
      'code', 'NO_PLAYABLE_MATCHES',
      'message', 'Assign competitors to both sides of at least one playable match',
      'fix_tab', 'bracket'
    ));
  ELSE
    -- Playable matches without a court and time: a reminder, not a blocker.
    -- A tournament can go live before anything is scheduled.
    SELECT array_agg(id) INTO v_unscheduled_matches
    FROM public.tournament_matches
    WHERE id = ANY(v_playable_matches)
      AND (court_number IS NULL OR NULLIF(BTRIM(court_number), '') IS NULL OR scheduled_at IS NULL);

    v_unscheduled_count := COALESCE(cardinality(v_unscheduled_matches), 0);
    IF v_unscheduled_count > 0 THEN
      v_warnings := array_append(v_warnings, jsonb_build_object(
        'code', 'UNSCHEDULED_PLAYABLE_MATCHES',
        'message', format('%s playable match(es) have no court and time yet', v_unscheduled_count),
        'count', v_unscheduled_count,
        'entity_ids', to_jsonb(v_unscheduled_matches),
        'fix_tab', 'schedule'
      ));
    END IF;

    -- Check if any scheduled playable match falls into an unavailable court blackout
    IF jsonb_array_length(COALESCE(v_tour.unavailable_court_periods, '[]'::jsonb)) > 0 THEN
      SELECT array_agg(m.id) INTO v_conflict_matches
      FROM public.tournament_matches m,
           jsonb_array_elements(v_tour.unavailable_court_periods) elem
      WHERE m.id = ANY(v_playable_matches)
        AND m.court_number IS NOT NULL
        AND m.scheduled_at IS NOT NULL
        AND LOWER(BTRIM(elem->>'court')) = LOWER(BTRIM(m.court_number))
        AND m.scheduled_at < (elem->>'end')::timestamptz
        AND (elem->>'start')::timestamptz < m.scheduled_at + ((COALESCE(v_tour.estimated_match_minutes, 30)) || ' minutes')::interval;

      v_blackout_count := COALESCE(cardinality(v_conflict_matches), 0);
      IF v_blackout_count > 0 THEN
        v_blockers := array_append(v_blockers, jsonb_build_object(
          'code', 'HARD_SCHEDULE_CONFLICT',
          'message', format('%s playable match(es) are scheduled during court blackout periods', v_blackout_count),
          'count', v_blackout_count,
          'entity_ids', to_jsonb(v_conflict_matches),
          'fix_tab', 'schedule'
        ));
      END IF;
    END IF;

    -- Match official coverage warning (non-blocking for club tournaments)
    SELECT COUNT(*) INTO v_unofficials_count
    FROM public.tournament_matches
    WHERE id = ANY(v_playable_matches)
      AND umpired_by IS NULL;

    IF v_unofficials_count > 0 THEN
      v_warnings := array_append(v_warnings, jsonb_build_object(
        'code', 'MISSING_OFFICIALS',
        'message', format('%s playable match(es) have no assigned umpire / official', v_unofficials_count),
        'count', v_unofficials_count,
        'fix_tab', 'officials'
      ));
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'action', p_action,
    'tournament_id', p_tournament_id,
    'allowed', (cardinality(v_blockers) = 0),
    'blockers', to_jsonb(v_blockers),
    'warnings', to_jsonb(v_warnings)
  );
END;
$function$;
