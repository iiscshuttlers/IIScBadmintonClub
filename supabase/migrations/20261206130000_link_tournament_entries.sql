-- Link tournament entries to app accounts.
--
-- Organisers often type entries in by name (the Staff Tournament: 8 of 40
-- Round 1 matches had an account on side 1), so most players got no pushes
-- and couldn't check in. Two ways to link an entry now:
--
-- 1. link_tournament_entry(participant, player, partner, claim): managers
--    (admins, creator, ORGANIZER officials) set the entry's player/partner
--    and, in the same transaction, every match slot of that category whose
--    label is the entry's name. Nothing is regenerated, so a hand-entered
--    draw stays exactly as it is. The linked players get an in-app notice.
-- 2. claim_tournament_entry(participant, my player id, role): a player taps
--    "This is me" on an unlinked entry. That files a pending claim (at most 3
--    pending per player per tournament) and tells the tournament's managers;
--    they approve it through link_tournament_entry (p_claim_id) or reject it.
--
-- Rollback: supabase/rollbacks/20261206130000_link_tournament_entries.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.tournament_entry_claims (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id  uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  participant_id uuid NOT NULL REFERENCES public.tournament_participants(id) ON DELETE CASCADE,
  player_id      uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  role           text NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'partner')),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  decided_at     timestamptz,
  decided_by     uuid
);

CREATE UNIQUE INDEX IF NOT EXISTS tournament_entry_claims_one_pending
  ON public.tournament_entry_claims (participant_id, player_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS tournament_entry_claims_tournament_idx
  ON public.tournament_entry_claims (tournament_id, status);

ALTER TABLE public.tournament_entry_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tec_read ON public.tournament_entry_claims;
CREATE POLICY tec_read ON public.tournament_entry_claims
  FOR SELECT TO authenticated
  USING (public.is_my_player_id(player_id) OR public.is_tournament_manager(tournament_id));
-- Writes only through the functions below.

REVOKE ALL ON public.tournament_entry_claims FROM anon;
GRANT SELECT ON public.tournament_entry_claims TO authenticated;

-- ---------- link ----------
CREATE OR REPLACE FUNCTION public.link_tournament_entry(
  p_participant_id uuid,
  p_player_id uuid DEFAULT NULL,
  p_partner_id uuid DEFAULT NULL,
  p_claim_id uuid DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_entry public.tournament_participants%ROWTYPE;
  v_tname text;
  v_label text;
  v_player uuid;
  v_partner uuid;
  v_slots integer := 0;
  v_n integer;
  v_who uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_entry FROM public.tournament_participants WHERE id = p_participant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.is_tournament_manager(v_entry.tournament_id) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers can link entries' USING ERRCODE = '42501';
  END IF;
  IF p_player_id IS NULL AND p_partner_id IS NULL THEN
    RAISE EXCEPTION 'Pick a player to link' USING ERRCODE = '22023';
  END IF;
  IF p_player_id IS NOT NULL AND p_player_id = p_partner_id THEN
    RAISE EXCEPTION 'Player and partner must be different people' USING ERRCODE = '22023';
  END IF;

  v_player := COALESCE(p_player_id, v_entry.player_id);
  v_partner := COALESCE(p_partner_id, v_entry.partner_id);
  UPDATE public.tournament_participants
     SET player_id = v_player, partner_id = v_partner
   WHERE id = p_participant_id;

  -- Draw slots that show this entry's name (case and spacing ignored).
  v_label := lower(regexp_replace(btrim(COALESCE(v_entry.display_name, '')), '\s+', ' ', 'g'));
  IF v_label <> '' THEN
    UPDATE public.tournament_matches m
       SET player1_id = v_player, player3_id = COALESCE(v_partner, m.player3_id)
     WHERE m.tournament_id = v_entry.tournament_id AND m.category = v_entry.category
       AND lower(regexp_replace(btrim(COALESCE(m.team1_label, '')), '\s+', ' ', 'g')) = v_label;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_slots := v_slots + v_n;
    UPDATE public.tournament_matches m
       SET player2_id = v_player, player4_id = COALESCE(v_partner, m.player4_id)
     WHERE m.tournament_id = v_entry.tournament_id AND m.category = v_entry.category
       AND lower(regexp_replace(btrim(COALESCE(m.team2_label, '')), '\s+', ' ', 'g')) = v_label;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_slots := v_slots + v_n;
  END IF;

  IF p_claim_id IS NOT NULL THEN
    UPDATE public.tournament_entry_claims
       SET status = 'approved', decided_at = now(), decided_by = auth.uid()
     WHERE id = p_claim_id AND participant_id = p_participant_id AND status = 'pending';
  END IF;
  -- Other pending claims on a slot that is now filled can't be right.
  UPDATE public.tournament_entry_claims c
     SET status = 'rejected', decided_at = now(), decided_by = auth.uid()
   WHERE c.participant_id = p_participant_id AND c.status = 'pending'
     AND ((c.role = 'player' AND v_player IS NOT NULL AND c.player_id <> v_player)
       OR (c.role = 'partner' AND v_partner IS NOT NULL AND c.player_id <> v_partner));

  SELECT name INTO v_tname FROM public.tournaments WHERE id = v_entry.tournament_id;
  FOREACH v_who IN ARRAY ARRAY[p_player_id, p_partner_id] LOOP
    CONTINUE WHEN v_who IS NULL;
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (v_who, 'You''re linked to your entry',
            format('Your entry "%s" in %s is now on your account. You''ll get match alerts and can check in.',
                   COALESCE(v_entry.display_name, v_entry.category), COALESCE(v_tname, 'the tournament')),
            'tournament_alert', format('/tournaments/%s', v_entry.tournament_id));
  END LOOP;

  RETURN jsonb_build_object('linked', true, 'slots', v_slots, 'player_id', v_player, 'partner_id', v_partner);
END;
$function$;

-- ---------- claim ("This is me") ----------
CREATE OR REPLACE FUNCTION public.claim_tournament_entry(
  p_participant_id uuid,
  p_player_id uuid,
  p_role text DEFAULT 'player'
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_entry public.tournament_participants%ROWTYPE;
  v_t public.tournaments%ROWTYPE;
  v_name text;
  v_pending integer;
  v_id uuid;
  v_mgr uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_my_player_id(p_player_id) THEN
    RAISE EXCEPTION 'You can only claim an entry for yourself' USING ERRCODE = '42501';
  END IF;
  IF p_role NOT IN ('player', 'partner') THEN
    RAISE EXCEPTION 'Unknown role %', p_role USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_entry FROM public.tournament_participants WHERE id = p_participant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_t FROM public.tournaments WHERE id = v_entry.tournament_id;
  IF v_t.status IN ('draft', 'deleted') THEN
    RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'P0002';
  END IF;
  IF (p_role = 'player' AND v_entry.player_id IS NOT NULL) OR (p_role = 'partner' AND v_entry.partner_id IS NOT NULL) THEN
    RAISE EXCEPTION 'This entry is already linked to an account' USING ERRCODE = '23505';
  END IF;
  IF p_player_id IN (v_entry.player_id, v_entry.partner_id) THEN
    RAISE EXCEPTION 'This entry is already yours' USING ERRCODE = '23505';
  END IF;

  SELECT count(*) INTO v_pending FROM public.tournament_entry_claims
   WHERE tournament_id = v_entry.tournament_id AND player_id = p_player_id AND status = 'pending';
  IF v_pending >= 3 THEN
    RAISE EXCEPTION 'You already have 3 claims waiting for the organisers' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.tournament_entry_claims (tournament_id, participant_id, player_id, role)
  VALUES (v_entry.tournament_id, p_participant_id, p_player_id, p_role)
  ON CONFLICT (participant_id, player_id) WHERE status = 'pending' DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN jsonb_build_object('claimed', true, 'already', true);
  END IF;

  SELECT full_name INTO v_name FROM public.players WHERE id = p_player_id;
  FOR v_mgr IN
    SELECT DISTINCT u FROM (
      SELECT v_t.created_by AS u
      UNION SELECT o.user_id FROM public.tournament_officials o
             WHERE o.tournament_id = v_entry.tournament_id AND o.role = 'ORGANIZER'
    ) s WHERE u IS NOT NULL
  LOOP
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (v_mgr, 'Entry claim to review',
            format('%s says they are "%s" in %s (%s). Approve or reject it in the Tournament Manager.',
                   COALESCE(v_name, 'A player'), COALESCE(v_entry.display_name, 'an entry'), v_entry.category, v_t.name),
            'tournament_alert', format('/tournament-admin?id=%s#tournaments/participants', v_entry.tournament_id));
  END LOOP;

  RETURN jsonb_build_object('claimed', true, 'claim_id', v_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.reject_tournament_entry_claim(p_claim_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_c public.tournament_entry_claims%ROWTYPE;
BEGIN
  SELECT * INTO v_c FROM public.tournament_entry_claims WHERE id = p_claim_id;
  IF NOT FOUND OR NOT public.is_tournament_manager(v_c.tournament_id) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers can reject a claim' USING ERRCODE = '42501';
  END IF;
  UPDATE public.tournament_entry_claims
     SET status = 'rejected', decided_at = now(), decided_by = auth.uid()
   WHERE id = p_claim_id AND status = 'pending';
END;
$function$;

REVOKE ALL ON FUNCTION public.link_tournament_entry(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_tournament_entry(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_tournament_entry_claim(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_tournament_entry(uuid, uuid, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_tournament_entry(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_tournament_entry_claim(uuid) TO authenticated, service_role;

COMMIT;
