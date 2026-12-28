-- Draws anyone can check.
--
-- "Draw unseeded players at random" (organiser, Participants tab):
--   1. start_random_draw logs the category's unseeded entries in the order the
--      organiser's screen sent them, THEN makes the draw number on the server,
--      in the same call. Nobody knows the number before the list is fixed.
--   2. The client shuffles that list with the number (client/src/lib/fairDraw.ts,
--      method "fairdraw-v1") and sends the order to save_random_draw.
--   3. save_random_draw re-runs the same shuffle here (fair_draw_shuffle, the
--      SQL twin of fairShuffle), refuses any other order, and writes the seeds
--      in one transaction.
-- Re-drawing is allowed until a match of the category is played; every
-- attempt stays in tournament_draw_records. Anyone who can see the tournament
-- can read the log and re-run the shuffle in their browser ("Check the draw"
-- on the Draw tab).
--
-- Which entries move (twin of planRandomDraw): everyone except the published
-- seeds (publishedSeedCount in client/src/lib/seeding.ts) and bye fillers
-- ("BYE", "Buffer Player" with no player). They swap among the seed numbers
-- (draw positions) they already hold.
--
-- Rollback: supabase/rollbacks/20261222120000_checkable_draws.rollback.sql

-- ------------------------------------------------------------------ table --
CREATE TABLE IF NOT EXISTS public.tournament_draw_records (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id   uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  category        text NOT NULL,
  attempt         integer NOT NULL CHECK (attempt > 0),
  algorithm       text NOT NULL DEFAULT 'fairdraw-v1',
  -- Below 2^48: exact as a JSON number and in JavaScript.
  draw_number     bigint NOT NULL CHECK (draw_number >= 0 AND draw_number < 281474976710656),
  -- The list as given: [{"id": participant id, "name": shown name}, ...]
  entries         jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array'),
  -- Seed numbers the drawn entries fill, lowest first.
  positions       integer[] NOT NULL,
  -- Published seeds that kept their place.
  fixed_seeds     integer NOT NULL DEFAULT 0 CHECK (fixed_seeds >= 0),
  -- The saved order (participant ids); NULL while not saved.
  result          uuid[],
  created_by      uuid REFERENCES public.players(id) ON DELETE SET NULL,
  created_by_name text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  saved_at        timestamptz,
  UNIQUE (tournament_id, category, attempt)
);

ALTER TABLE public.tournament_draw_records ENABLE ROW LEVEL SECURITY;

-- Writes only through the functions below.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.tournament_draw_records FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tournament_draw_records TO anon, authenticated;

-- Public like the draw itself (tp_public_read): not drafts, not the trash.
DROP POLICY IF EXISTS tdr_public_read ON public.tournament_draw_records;
CREATE POLICY tdr_public_read ON public.tournament_draw_records
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.tournaments t
     WHERE t.id = tournament_draw_records.tournament_id
       AND t.status <> ALL (ARRAY['draft'::text, 'deleted'::text])));

-- Organisers also see their draft's log.
DROP POLICY IF EXISTS tdr_manager_read ON public.tournament_draw_records;
CREATE POLICY tdr_manager_read ON public.tournament_draw_records
  FOR SELECT TO authenticated
  USING (public.is_tournament_manager(tournament_id));

-- ---------------------------------------------------------------- helpers --
-- Twin of publishedSeedCount (client/src/lib/seeding.ts).
CREATE OR REPLACE FUNCTION public.draw_published_seed_count(p_entries integer)
RETURNS integer
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_entries >= 64 THEN 16
    WHEN p_entries >= 32 THEN 8
    WHEN p_entries >= 16 THEN 4
    WHEN p_entries >= 4  THEN 2
    ELSE 0
  END
$$;

-- "BYE" / "Buffer" / "Buffer Player" (isByeLabel in client/src/lib/slotLabel.ts).
CREATE OR REPLACE FUNCTION public.draw_is_bye_label(p_label text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(p_label, '') ~* '^\s*(bye|buffer(\s+player)?)\s*$'
$$;

-- A match of the category is in play or decided (bye walkovers aside: the
-- generator records those as soon as the draw is made).
CREATE OR REPLACE FUNCTION public.draw_category_started(p_tournament_id uuid, p_category text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tournament_matches m
     WHERE m.tournament_id = p_tournament_id
       AND upper(btrim(m.category)) = upper(btrim(p_category))
       AND NOT public.draw_is_bye_label(m.team1_label)
       AND NOT public.draw_is_bye_label(m.team2_label)
       AND (lower(coalesce(m.status, '')) NOT IN ('scheduled', 'pending')
            OR m.started_at IS NOT NULL OR m.winner_side IS NOT NULL))
$$;

-- The entries a random draw must move: not a published seed, not a bye filler.
CREATE OR REPLACE FUNCTION public.draw_movable_ids(p_tournament_id uuid, p_category text)
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH c AS (
    SELECT public.draw_published_seed_count(count(*)::int) AS fixed
      FROM public.tournament_participants
     WHERE tournament_id = p_tournament_id AND category = p_category)
  SELECT coalesce(array_agg(tp.id), ARRAY[]::uuid[])
    FROM public.tournament_participants tp, c
   WHERE tp.tournament_id = p_tournament_id AND tp.category = p_category
     AND NOT (tp.seed IS NOT NULL AND tp.seed BETWEEN 1 AND c.fixed)
     AND NOT (tp.player_id IS NULL AND public.draw_is_bye_label(tp.display_name))
$$;

-- SQL twin of fairShuffle (client/src/lib/fairDraw.ts, "fairdraw-v1"):
-- sfc32 started from (lo, hi, 0x9e3779b9, 0x243f6a88), 15 outputs skipped,
-- then Fisher-Yates from the end with rejection sampling. Unsigned 32-bit
-- words are kept in bigint and masked after every step.
CREATE OR REPLACE FUNCTION public.fair_draw_shuffle(p_items uuid[], p_number bigint)
RETURNS uuid[]
LANGUAGE plpgsql IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  m     constant bigint := 4294967295;
  two32 constant bigint := 4294967296;
  a bigint;
  b bigint;
  c bigint;
  d bigint;
  t bigint;
  k bigint;
  lim bigint;
  j integer;
  tmp uuid;
  v_out uuid[] := coalesce(p_items, ARRAY[]::uuid[]);
  n integer := coalesce(cardinality(p_items), 0);
BEGIN
  IF p_number IS NULL OR p_number < 0 OR p_number >= 281474976710656 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'draw_bad_number: a draw number is a whole number below 2^48';
  END IF;
  a := p_number % two32;
  b := p_number / two32;
  c := 2654435769;  -- 0x9e3779b9
  d := 608135816;   -- 0x243f6a88
  FOR s IN 1..15 LOOP
    t := (a + b + d) & m;
    d := (d + 1) & m;
    a := b # (b >> 9);
    b := (c + (c << 3)) & m;
    c := ((c << 21) & m) | (c >> 11);
    c := (c + t) & m;
  END LOOP;
  -- i is the 1-based position of the last unshuffled item; j is picked in 1..i.
  FOR i IN REVERSE n..2 LOOP
    k := i;
    lim := two32 - (two32 % k);
    LOOP
      t := (a + b + d) & m;
      d := (d + 1) & m;
      a := b # (b >> 9);
      b := (c + (c << 3)) & m;
      c := ((c << 21) & m) | (c >> 11);
      c := (c + t) & m;
      EXIT WHEN t < lim;
    END LOOP;
    j := (t % k)::integer + 1;
    tmp := v_out[i];
    v_out[i] := v_out[j];
    v_out[j] := tmp;
  END LOOP;
  RETURN v_out;
END
$$;

-- ------------------------------------------------------------------- RPCs --
-- p_entry_ids: the unseeded entries in the order the organiser's screen shows
-- them (current seed order). Returns the logged list and the new draw number.
CREATE OR REPLACE FUNCTION public.start_random_draw(p_tournament_id uuid, p_category text, p_entry_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_t public.tournaments%ROWTYPE;
  v_total integer;
  v_fixed integer;
  v_expected uuid[];
  v_entries jsonb;
  v_positions integer[];
  v_attempt integer;
  v_number bigint;
  v_id uuid;
  v_me uuid := public.resolve_my_player_id();
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_tournament_manager(p_tournament_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'draw_forbidden: only the tournament''s organisers can draw';
  END IF;
  SELECT * INTO v_t FROM public.tournaments WHERE id = p_tournament_id;
  IF NOT FOUND OR v_t.status = 'deleted' THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'not_found');
  END IF;
  IF upper(coalesce(v_t.format_family, '')) = 'TEAM' THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'team_event');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('draw:' || p_tournament_id::text || ':' || p_category));

  IF public.draw_category_started(p_tournament_id, p_category) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'draw_started');
  END IF;
  IF p_entry_ids IS NULL OR cardinality(p_entry_ids) < 2 THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'too_few');
  END IF;
  IF (SELECT count(DISTINCT x) FROM unnest(p_entry_ids) x) <> cardinality(p_entry_ids) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'entries_changed');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.tournament_participants
     WHERE tournament_id = p_tournament_id AND category = p_category AND seed IS NOT NULL
     GROUP BY seed HAVING count(*) > 1) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'seeds_repeated');
  END IF;

  -- The list must be exactly the entries that move: nobody left out, nobody extra.
  v_expected := public.draw_movable_ids(p_tournament_id, p_category);
  IF NOT (v_expected @> p_entry_ids AND p_entry_ids @> v_expected) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'entries_changed');
  END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_participants WHERE id = ANY (p_entry_ids) AND seed IS NULL) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'seeds_missing');
  END IF;

  SELECT count(*)::int INTO v_total FROM public.tournament_participants
   WHERE tournament_id = p_tournament_id AND category = p_category;
  v_fixed := public.draw_published_seed_count(v_total);

  SELECT jsonb_agg(jsonb_build_object('id', tp.id, 'name', coalesce(nullif(btrim(tp.display_name), ''), 'Entry')) ORDER BY u.ord),
         array_agg(tp.seed ORDER BY tp.seed)
    INTO v_entries, v_positions
    FROM unnest(p_entry_ids) WITH ORDINALITY u(id, ord)
    JOIN public.tournament_participants tp ON tp.id = u.id;

  SELECT coalesce(max(attempt), 0) + 1 INTO v_attempt
    FROM public.tournament_draw_records
   WHERE tournament_id = p_tournament_id AND category = p_category;

  -- 48 random bits (gen_random_uuid uses the server's strong random source;
  -- the first 12 hex digits of a v4 UUID are all random).
  v_number := ('x' || lpad(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), 16, '0'))::bit(64)::bigint;

  INSERT INTO public.tournament_draw_records
    (tournament_id, category, attempt, algorithm, draw_number, entries, positions, fixed_seeds, created_by, created_by_name)
  VALUES
    (p_tournament_id, p_category, v_attempt, 'fairdraw-v1', v_number, v_entries, v_positions, v_fixed, v_me,
     (SELECT nullif(btrim(full_name), '') FROM public.players WHERE id = v_me))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'status', 'started', 'id', v_id, 'attempt', v_attempt, 'algorithm', 'fairdraw-v1',
    'draw_number', v_number, 'entries', v_entries, 'positions', to_jsonb(v_positions), 'fixed_seeds', v_fixed);
END
$$;

-- p_order: the drawn order (participant ids). Must be the shuffle of the
-- logged list with the logged number; the seeds are written here.
CREATE OR REPLACE FUNCTION public.save_random_draw(p_draw_id uuid, p_order uuid[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r public.tournament_draw_records%ROWTYPE;
  v_ids uuid[];
  v_now integer[];
BEGIN
  SELECT * INTO r FROM public.tournament_draw_records WHERE id = p_draw_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'refused', 'reason', 'not_found'); END IF;
  IF auth.uid() IS NULL OR NOT public.is_tournament_manager(r.tournament_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'draw_forbidden: only the tournament''s organisers can draw';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('draw:' || r.tournament_id::text || ':' || r.category));
  SELECT * INTO r FROM public.tournament_draw_records WHERE id = p_draw_id;

  IF r.result IS NOT NULL THEN RETURN jsonb_build_object('status', 'refused', 'reason', 'already_saved'); END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_draw_records
              WHERE tournament_id = r.tournament_id AND category = r.category AND attempt > r.attempt) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'superseded');
  END IF;
  IF public.draw_category_started(r.tournament_id, r.category) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'draw_started');
  END IF;

  SELECT array_agg((e.value->>'id')::uuid ORDER BY e.ordinality) INTO v_ids
    FROM jsonb_array_elements(r.entries) WITH ORDINALITY e;
  IF p_order IS NULL OR p_order IS DISTINCT FROM public.fair_draw_shuffle(v_ids, r.draw_number) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'not_the_draw');
  END IF;

  -- Nothing changed since the list was logged: same movers, same positions.
  v_now := (SELECT array_agg(seed ORDER BY seed) FROM public.tournament_participants WHERE id = ANY (v_ids));
  IF v_now IS DISTINCT FROM r.positions
     OR NOT (public.draw_movable_ids(r.tournament_id, r.category) @> v_ids
             AND v_ids @> public.draw_movable_ids(r.tournament_id, r.category)) THEN
    RETURN jsonb_build_object('status', 'refused', 'reason', 'entries_changed');
  END IF;

  UPDATE public.tournament_participants tp
     SET seed = r.positions[u.ord], updated_at = now()
    FROM unnest(p_order) WITH ORDINALITY u(id, ord)
   WHERE tp.id = u.id AND tp.seed IS DISTINCT FROM r.positions[u.ord];

  UPDATE public.tournament_draw_records SET result = p_order, saved_at = now() WHERE id = r.id;

  RETURN jsonb_build_object(
    'status', 'saved', 'attempt', r.attempt,
    'has_draw', EXISTS (SELECT 1 FROM public.tournament_matches m
                         WHERE m.tournament_id = r.tournament_id
                           AND upper(btrim(m.category)) = upper(btrim(r.category))));
END
$$;

-- ----------------------------------------------------------------- grants --
-- Supabase's default privileges grant EXECUTE to anon/authenticated on new
-- functions: revoke everything, then grant the two client calls.
REVOKE ALL ON FUNCTION public.draw_published_seed_count(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.draw_is_bye_label(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.draw_category_started(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.draw_movable_ids(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fair_draw_shuffle(uuid[], bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.start_random_draw(uuid, text, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_random_draw(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_random_draw(uuid, text, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_random_draw(uuid, uuid[]) TO authenticated;
