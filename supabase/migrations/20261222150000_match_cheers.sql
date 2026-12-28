-- Live cheers on tournament matches.
--
-- While a tournament match is live, signed-in members tap a cheer (clap or
-- fire) for either side. Counts are kept per match in one aggregate row, so
-- every screen reads a single small row, and the row is in the realtime
-- publication so the match page, the TV scoreboard and the venue screen
-- update as cheers arrive. Signed-out viewers can read the counts.
--
-- All writes go through public.cheer_tournament_match, which enforces:
--   * signed in;
--   * the tournament is public (not draft or trashed) and has cheers on
--     (tournaments.cheers_enabled, default true; organisers turn it off);
--   * the match is live (the same statuses the app shows as live);
--   * one cheer per user per match every 3 seconds;
--   * at most 30 cheers per user per match.
-- The per-user tally lives in tournament_match_cheer_users, which no client
-- can read or write.
--
-- Rollback: supabase/rollbacks/20261222150000_match_cheers.rollback.sql

BEGIN;

-- Organisers' switch (Settings → Sponsors & cheers). Managers already update
-- their tournament through tournaments_manager_update.
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS cheers_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.tournament_match_cheers (
  match_id uuid PRIMARY KEY REFERENCES public.tournament_matches(id) ON DELETE CASCADE,
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  side1_clap integer NOT NULL DEFAULT 0 CHECK (side1_clap >= 0),
  side1_fire integer NOT NULL DEFAULT 0 CHECK (side1_fire >= 0),
  side2_clap integer NOT NULL DEFAULT 0 CHECK (side2_clap >= 0),
  side2_fire integer NOT NULL DEFAULT 0 CHECK (side2_fire >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tournament_match_cheers_tournament_idx
  ON public.tournament_match_cheers (tournament_id);

ALTER TABLE public.tournament_match_cheers ENABLE ROW LEVEL SECURITY;

-- Counts of public tournaments' matches are public (signed out too).
DROP POLICY IF EXISTS tmc_public_read ON public.tournament_match_cheers;
CREATE POLICY tmc_public_read ON public.tournament_match_cheers
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.tournaments t
     WHERE t.id = tournament_match_cheers.tournament_id
       AND t.status <> ALL (ARRAY['draft'::text, 'deleted'::text])));

REVOKE ALL ON public.tournament_match_cheers FROM anon, authenticated;
GRANT SELECT ON public.tournament_match_cheers TO anon, authenticated;

-- Who cheered how often and when (rate limit and cap). No client access.
CREATE TABLE IF NOT EXISTS public.tournament_match_cheer_users (
  match_id uuid NOT NULL REFERENCES public.tournament_matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  cheers integer NOT NULL DEFAULT 0 CHECK (cheers >= 0),
  last_cheer_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id)
);

ALTER TABLE public.tournament_match_cheer_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournament_match_cheer_users FROM anon, authenticated;

-- Realtime: the aggregate row only. Its own client channel, so a database
-- without this migration fails just that channel.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'tournament_match_cheers'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tournament_match_cheers;
  END IF;
END $$;

-- One cheer. Returns { accepted, reason?, remaining, retry_in?, counts }.
-- Refusals that are part of normal use (too fast, cap reached, match not
-- live, cheers off) come back as accepted = false, not as errors.
CREATE OR REPLACE FUNCTION public.cheer_tournament_match(p_match_id uuid, p_side integer, p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_gap constant interval := interval '3 seconds';
  c_cap constant integer := 30;
  v_uid uuid := auth.uid();
  v_tournament_id uuid;
  v_match_status text;
  v_t_status text;
  v_enabled boolean;
  v_used integer;
  v_last timestamptz;
  v_row public.tournament_match_cheers%ROWTYPE;
  v_counts jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to cheer' USING ERRCODE = '42501';
  END IF;
  IF p_side IS NULL OR p_side NOT IN (1, 2) THEN
    RAISE EXCEPTION 'Pick a side' USING ERRCODE = '22023';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('clap', 'fire') THEN
    RAISE EXCEPTION 'Unknown cheer' USING ERRCODE = '22023';
  END IF;

  SELECT m.tournament_id, lower(COALESCE(m.status, '')), t.status, COALESCE(t.cheers_enabled, true)
    INTO v_tournament_id, v_match_status, v_t_status, v_enabled
    FROM public.tournament_matches m
    JOIN public.tournaments t ON t.id = m.tournament_id
   WHERE m.id = p_match_id;
  IF NOT FOUND OR v_t_status IN ('draft', 'deleted') THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_row FROM public.tournament_match_cheers WHERE match_id = p_match_id;
  v_counts := jsonb_build_object(
    'side1_clap', COALESCE(v_row.side1_clap, 0), 'side1_fire', COALESCE(v_row.side1_fire, 0),
    'side2_clap', COALESCE(v_row.side2_clap, 0), 'side2_fire', COALESCE(v_row.side2_fire, 0));

  IF NOT v_enabled THEN
    RETURN jsonb_build_object('accepted', false, 'reason', 'off', 'remaining', 0, 'counts', v_counts);
  END IF;
  -- Same set as LIVE_STATUSES in client/src/lib/matchView.ts.
  IF v_match_status NOT IN ('in_progress', 'playing', 'live', 'ongoing') THEN
    RETURN jsonb_build_object('accepted', false, 'reason', 'not_live', 'remaining', 0, 'counts', v_counts);
  END IF;

  INSERT INTO public.tournament_match_cheer_users AS u (match_id, user_id, cheers, last_cheer_at)
  VALUES (p_match_id, v_uid, 1, clock_timestamp())
  ON CONFLICT (match_id, user_id) DO UPDATE
     SET cheers = u.cheers + 1,
         last_cheer_at = clock_timestamp()
   WHERE u.last_cheer_at <= clock_timestamp() - c_gap
     AND u.cheers < c_cap
  RETURNING cheers INTO v_used;

  IF v_used IS NULL THEN
    SELECT cheers, last_cheer_at INTO v_used, v_last
      FROM public.tournament_match_cheer_users
     WHERE match_id = p_match_id AND user_id = v_uid;
    IF v_used >= c_cap THEN
      RETURN jsonb_build_object('accepted', false, 'reason', 'cap', 'remaining', 0, 'counts', v_counts);
    END IF;
    RETURN jsonb_build_object(
      'accepted', false, 'reason', 'too_fast', 'remaining', c_cap - v_used,
      'retry_in', GREATEST(0, ceil(extract(epoch FROM (v_last + c_gap - clock_timestamp())) * 1000)),
      'counts', v_counts);
  END IF;

  INSERT INTO public.tournament_match_cheers AS c
         (match_id, tournament_id, side1_clap, side1_fire, side2_clap, side2_fire, updated_at)
  VALUES (p_match_id, v_tournament_id,
          CASE WHEN p_side = 1 AND p_kind = 'clap' THEN 1 ELSE 0 END,
          CASE WHEN p_side = 1 AND p_kind = 'fire' THEN 1 ELSE 0 END,
          CASE WHEN p_side = 2 AND p_kind = 'clap' THEN 1 ELSE 0 END,
          CASE WHEN p_side = 2 AND p_kind = 'fire' THEN 1 ELSE 0 END,
          now())
  ON CONFLICT (match_id) DO UPDATE
     SET side1_clap = c.side1_clap + EXCLUDED.side1_clap,
         side1_fire = c.side1_fire + EXCLUDED.side1_fire,
         side2_clap = c.side2_clap + EXCLUDED.side2_clap,
         side2_fire = c.side2_fire + EXCLUDED.side2_fire,
         updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'accepted', true,
    'remaining', c_cap - v_used,
    'counts', jsonb_build_object(
      'side1_clap', v_row.side1_clap, 'side1_fire', v_row.side1_fire,
      'side2_clap', v_row.side2_clap, 'side2_fire', v_row.side2_fire));
END;
$function$;

REVOKE ALL ON FUNCTION public.cheer_tournament_match(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cheer_tournament_match(uuid, integer, text) TO authenticated, service_role;

COMMIT;
