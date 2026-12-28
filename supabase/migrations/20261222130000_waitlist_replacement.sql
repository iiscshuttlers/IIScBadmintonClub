-- Fill a withdrawn slot from the waitlist.
--
-- After the draw a player asks to withdraw (request_late_withdrawal, migration
-- 20261123150100). Until now the organiser could only give a walkover. Now,
-- while the slot's first match hasn't started, they can put a waitlisted entry
-- of the same category into that slot instead:
--   * the participant row keeps its id, seed and entry round (= the draw
--     position) and now holds the incoming pair;
--   * the draw rows that hold the withdrawn pair (its not-started first match,
--     plus any bye row it went through) get the new names and ids, in this
--     same transaction, so the bracket never shows a half-done swap;
--   * the waitlist row goes, the withdrawal request becomes 'replaced' and
--     keeps the withdrawn pair (player_ids) plus who replaced them, and both
--     changes are in tournament_entry_events (and the club inbox backup);
--   * the incoming players get the usual registration alert (in-app, push and
--     email, kind 'waitlist_promoted' with into_draw), the withdrawn pair a
--     'withdrawal_done'.
-- Refused once that first match has started or finished. Individual events
-- only: team events have no waitlist.
--
-- Rollback: supabase/rollbacks/20261222130000_waitlist_replacement.rollback.sql

ALTER TABLE public.tournament_withdrawal_requests
  ADD COLUMN IF NOT EXISTS replacement jsonb;

ALTER TABLE public.tournament_withdrawal_requests
  DROP CONSTRAINT IF EXISTS tournament_withdrawal_requests_status_check;
ALTER TABLE public.tournament_withdrawal_requests
  ADD CONSTRAINT tournament_withdrawal_requests_status_check
  CHECK (status IN ('pending', 'waiting_opponent', 'removed', 'walkover', 'dismissed', 'replaced'));

-- Why a withdrawn entry's slot can't be filled now, or NULL when it can.
-- p_ids: the withdrawn entry's player ids. Bye rows ("BYE" / "Buffer Player"
-- on either side) don't count as matches; every other row that holds the
-- entry must still be unplayed.
CREATE OR REPLACE FUNCTION public.withdrawn_slot_block_reason(p_tournament_id uuid, p_category text, p_ids uuid[])
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH mine AS (
    SELECT m.*,
           coalesce(m.team1_label, '') ~* '^\s*(bye|buffer(\s+player)?)\s*$'
             OR coalesce(m.team2_label, '') ~* '^\s*(bye|buffer(\s+player)?)\s*$' AS is_bye
      FROM public.tournament_matches m
     WHERE m.tournament_id = p_tournament_id
       AND upper(btrim(m.category)) = upper(btrim(p_category))
       AND ARRAY[m.player1_id, m.player3_id, m.player2_id, m.player4_id] && p_ids)
  SELECT CASE
    WHEN coalesce(cardinality(p_ids), 0) = 0 OR NOT EXISTS (SELECT 1 FROM mine WHERE NOT is_bye) THEN 'not_in_draw'
    WHEN EXISTS (
      SELECT 1 FROM mine
       WHERE NOT is_bye
         AND (lower(coalesce(status, '')) NOT IN ('scheduled', 'pending')
              OR started_at IS NOT NULL
              OR winner_side IS NOT NULL
              OR nullif(btrim(coalesce(score, '')), '') IS NOT NULL)) THEN 'first_match_started'
  END
$$;

-- For the organiser's Registration view: every open withdrawal request of the
-- tournament, whether its slot can be filled, and the category's waitlist
-- (oldest first). Managers only.
CREATE OR REPLACE FUNCTION public.withdrawn_slot_options(p_tournament_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_tournament_manager(p_tournament_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'registration_forbidden: organisers only';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'request_id', r.id,
             'category', r.category,
             'participant_id', tp.id,
             'seed', tp.seed,
             'entry_name', coalesce(tp.display_name, public.reg_display(tp.player_id, tp.partner_id)),
             'blocked', CASE
               WHEN tp.id IS NULL THEN 'entry_gone'
               WHEN NOT public.reg_category_has_draw(r.tournament_id, r.category) THEN 'no_draw'
               ELSE public.withdrawn_slot_block_reason(r.tournament_id, r.category,
                      array_remove(ARRAY[tp.player_id, tp.partner_id], NULL))
             END,
             'waitlist', coalesce((
               SELECT jsonb_agg(jsonb_build_object(
                        'id', w.id,
                        'player_id', w.player_id,
                        'partner_id', w.partner_id,
                        'name', public.reg_display(w.player_id, w.partner_id),
                        'has_partner', w.partner_id IS NOT NULL,
                        'joined_at', w.created_at) ORDER BY w.created_at, w.id)
                 FROM public.tournament_waitlist w
                WHERE w.tournament_id = r.tournament_id AND w.category = r.category), '[]'::jsonb))
           ORDER BY r.created_at)
      FROM public.tournament_withdrawal_requests r
      LEFT JOIN public.tournament_participants tp ON tp.id = r.participant_id
     WHERE r.tournament_id = p_tournament_id
       AND r.status IN ('pending', 'waiting_opponent')), '[]'::jsonb);
END
$$;

-- "Put into the draw": the waitlisted entry takes the withdrawn entry's slot.
CREATE OR REPLACE FUNCTION public.fill_withdrawn_slot(p_request_id uuid, p_waitlist_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r public.tournament_withdrawal_requests%ROWTYPE;
  v_row public.tournament_participants%ROWTYPE;
  w public.tournament_waitlist%ROWTYPE;
  v_old_ids uuid[];
  v_new_ids uuid[];
  v_label text;
  v_reason text;
  v_matches integer := 0;
  v_id uuid;
BEGIN
  SELECT * INTO r FROM public.tournament_withdrawal_requests WHERE id = p_request_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'refused', 'reason', 'not_found'); END IF;
  IF auth.uid() IS NULL OR NOT public.is_tournament_manager(r.tournament_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'registration_forbidden: organisers only';
  END IF;

  -- The registration lock: no player RPC or organiser edit runs alongside.
  PERFORM public.reg_lock(r.tournament_id);
  SELECT * INTO r FROM public.tournament_withdrawal_requests WHERE id = p_request_id FOR UPDATE;
  IF r.status NOT IN ('pending', 'waiting_opponent') THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'request_closed', 'request_status', r.status);
  END IF;

  SELECT * INTO v_row FROM public.tournament_participants WHERE id = r.participant_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'refused', 'reason', 'entry_gone'); END IF;
  IF NOT public.reg_category_has_draw(r.tournament_id, r.category) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'no_draw');
  END IF;
  v_old_ids := array_remove(ARRAY[v_row.player_id, v_row.partner_id], NULL);
  -- Lock the withdrawn pair's draw rows before the "started?" check, so an
  -- umpire can't start the match between the check and the swap below.
  PERFORM 1 FROM public.tournament_matches mm
   WHERE mm.tournament_id = r.tournament_id
     AND upper(btrim(mm.category)) = upper(btrim(r.category))
     AND ARRAY[mm.player1_id, mm.player3_id, mm.player2_id, mm.player4_id] && v_old_ids
   FOR UPDATE;
  v_reason := public.withdrawn_slot_block_reason(r.tournament_id, r.category, v_old_ids);
  IF v_reason IS NOT NULL THEN RETURN jsonb_build_object('status', 'refused', 'reason', v_reason); END IF;

  SELECT * INTO w FROM public.tournament_waitlist WHERE id = p_waitlist_id FOR UPDATE;
  IF NOT FOUND OR w.tournament_id <> r.tournament_id OR w.category <> r.category THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'waitlist_gone');
  END IF;
  v_new_ids := array_remove(ARRAY[w.player_id, w.partner_id], NULL);
  -- Entered in this category already (another row, or the withdrawn pair itself).
  IF v_new_ids && v_old_ids OR EXISTS (
       SELECT 1 FROM public.tournament_participants tp
        WHERE tp.tournament_id = r.tournament_id AND tp.category = r.category AND tp.id <> v_row.id
          AND ARRAY[tp.player_id, tp.partner_id] && v_new_ids) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'already_entered');
  END IF;

  v_label := public.reg_display(w.player_id, w.partner_id);

  -- 1. The slot changes hands. A guest partner's private phone belonged to
  --    the withdrawn pair, so it goes too; the public email copy is cleared.
  DELETE FROM public.tournament_entry_contacts WHERE participant_id = v_row.id;
  UPDATE public.tournament_participants
     SET player_id = w.player_id,
         partner_id = w.partner_id,
         display_name = v_label,
         email = NULL,
         registered_by = coalesce(w.registered_by, w.player_id),
         source = 'app',
         looking_for_partner = false,
         updated_at = now()
   WHERE id = v_row.id;

  -- 2. The draw rows holding the withdrawn pair: its first match (not started,
  --    checked above) and any bye row before it.
  UPDATE public.tournament_matches m SET
    player1_id  = CASE WHEN x.side = 1 THEN w.player_id  ELSE m.player1_id END,
    player3_id  = CASE WHEN x.side = 1 THEN w.partner_id ELSE m.player3_id END,
    team1_label = CASE WHEN x.side = 1 THEN v_label      ELSE m.team1_label END,
    player2_id  = CASE WHEN x.side = 2 THEN w.player_id  ELSE m.player2_id END,
    player4_id  = CASE WHEN x.side = 2 THEN w.partner_id ELSE m.player4_id END,
    team2_label = CASE WHEN x.side = 2 THEN v_label      ELSE m.team2_label END,
    winner_id   = CASE WHEN m.winner_id = ANY (v_old_ids) THEN w.player_id ELSE m.winner_id END
  FROM (
    SELECT mm.id, CASE WHEN ARRAY[mm.player1_id, mm.player3_id] && v_old_ids THEN 1 ELSE 2 END AS side
      FROM public.tournament_matches mm
     WHERE mm.tournament_id = r.tournament_id
       AND upper(btrim(mm.category)) = upper(btrim(r.category))
       AND ARRAY[mm.player1_id, mm.player3_id, mm.player2_id, mm.player4_id] && v_old_ids
  ) x
  WHERE m.id = x.id;
  GET DIAGNOSTICS v_matches = ROW_COUNT;

  -- 3. Off the waitlist; the request is closed but keeps the withdrawn pair.
  DELETE FROM public.tournament_waitlist WHERE id = w.id;
  UPDATE public.tournament_withdrawal_requests
     SET status = 'replaced',
         resolved_at = now(),
         resolved_by = public.resolve_my_player_id(),
         replacement = jsonb_build_object(
           'player_id', w.player_id, 'partner_id', w.partner_id, 'name', v_label,
           'waitlist_joined_at', w.created_at, 'participant_id', v_row.id)
   WHERE id = r.id;

  -- 4. Who did what (and the club inbox backup copy).
  PERFORM public.reg_log_event(r.tournament_id, r.category, v_row.id, 'withdrawn', v_old_ids,
    public.reg_row_json(v_row.player_id, v_row.partner_id), '{"by":"organiser","late":true,"replaced":true}'::jsonb, true);
  PERFORM public.reg_log_event(r.tournament_id, r.category, v_row.id, 'promoted', v_new_ids, NULL,
    public.reg_row_json(w.player_id, w.partner_id) || '{"by":"organiser","into_draw":true}'::jsonb, true);

  -- 5. Alerts, the same way every registration notice goes (in-app, push, email).
  PERFORM public.enqueue_registration_notice(w.player_id, 'waitlist_promoted', r.tournament_id, r.category,
    jsonb_build_object('into_draw', true, 'partner_name', public.reg_player_name(w.partner_id)), true);
  PERFORM public.enqueue_registration_notice(w.partner_id, 'waitlist_promoted', r.tournament_id, r.category,
    jsonb_build_object('into_draw', true, 'partner_name', public.reg_player_name(w.player_id)), true);
  FOREACH v_id IN ARRAY v_old_ids LOOP
    PERFORM public.enqueue_registration_notice(v_id, 'withdrawal_done', r.tournament_id, r.category,
      '{"action":"replaced"}'::jsonb, true);
  END LOOP;

  RETURN jsonb_build_object('status', 'replaced', 'participant_id', v_row.id, 'name', v_label, 'matches_updated', v_matches);
END
$$;

REVOKE ALL ON FUNCTION public.withdrawn_slot_block_reason(uuid, text, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdrawn_slot_options(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fill_withdrawn_slot(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.withdrawn_slot_options(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fill_withdrawn_slot(uuid, uuid) TO authenticated;
