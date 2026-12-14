-- Rank movement per tournament (BWF comparison follow-up, 14 Dec 2026).
--
-- The club plays 3-5 tournaments a year and ratings only move in tournament
-- matches. ranking_movement compared current ranks with the latest weekly
-- snapshot at least 6 days old, so a week or two after each tournament every
-- row showed "–" until the next one. Movement is now measured from the last
-- weekly snapshot taken before the latest rating tournament began, and the
-- rows name that tournament ("▲3 since Staff Tournament").
--
-- Weekly snapshots carry on unchanged: they are the "before" and "after"
-- record of each tournament. No backfill: tournaments that began before the
-- first snapshot (15 Nov 2026) have no "before" ranks and are left out.
--
-- Read-only SECURITY INVOKER functions: callers see only the tournaments RLS
-- shows them (drafts and deleted ones never count either way).

-- Tournaments that moved ratings: count for Elo, have started and have at
-- least one decided match. before_date = last snapshot before the start;
-- after_date = first snapshot after the last day (NULL until one is taken).
CREATE OR REPLACE FUNCTION public.rated_tournaments()
RETURNS TABLE (tournament_id uuid, name text, start_date date, end_date date, before_date date, after_date date)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT t.id,
         t.name,
         t.start_date::date,
         coalesce(t.end_date, t.start_date)::date,
         (SELECT max(s.snapshot_date) FROM public.ranking_snapshots s
           WHERE s.snapshot_date < t.start_date::date),
         (SELECT min(s.snapshot_date) FROM public.ranking_snapshots s
           WHERE s.snapshot_date > coalesce(t.end_date, t.start_date)::date)
  FROM public.tournaments t
  WHERE t.counts_for_elo
    AND t.status NOT IN ('draft', 'deleted')
    AND t.start_date IS NOT NULL
    AND t.start_date::date <= (now() AT TIME ZONE 'Asia/Kolkata')::date
    AND EXISTS (
      SELECT 1 FROM public.tournament_matches m
      WHERE m.tournament_id = t.id AND m.status = 'completed' AND m.winner_side IS NOT NULL
    )
$$;

GRANT EXECUTE ON FUNCTION public.rated_tournaments() TO anon, authenticated;

-- The return type gains two columns, which CREATE OR REPLACE cannot do.
-- Older clients read columns by name, so the extra ones are harmless to them.
DROP FUNCTION IF EXISTS public.ranking_movement(text);

-- Movement since the latest rating tournament began (its "before" snapshot).
-- If that tournament has no earlier snapshot, fall back to the old rule (the
-- latest snapshot at least 6 days old) with no tournament named.
--   status: 'new'  never ranked in any earlier snapshot of this list
--           're'   ranked before, but not in the comparison snapshot
--           'moved' rank known in the comparison snapshot (delta may be 0)
CREATE FUNCTION public.ranking_movement(p_list text DEFAULT 'overall')
RETURNS TABLE (
  player_id uuid, rank integer, previous_rank integer, delta integer, status text,
  since date, peak_rank integer, since_tournament_id uuid, since_tournament text
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH last_t AS (
    SELECT r.tournament_id, r.name, r.before_date
    FROM public.rated_tournaments() r
    ORDER BY r.start_date DESC, r.end_date DESC, r.tournament_id
    LIMIT 1
  ),
  weekly AS (
    SELECT max(snapshot_date) AS d
    FROM public.ranking_snapshots
    WHERE list = p_list AND snapshot_date <= ((now() AT TIME ZONE 'Asia/Kolkata')::date - 6)
  ),
  base AS (
    SELECT coalesce((SELECT before_date FROM last_t), (SELECT d FROM weekly)) AS d,
           (SELECT tournament_id FROM last_t WHERE before_date IS NOT NULL) AS tid,
           (SELECT name FROM last_t WHERE before_date IS NOT NULL) AS tname
  ),
  cur AS (SELECT * FROM public.current_club_ranks() WHERE list = p_list)
  SELECT c.player_id,
         c.rank,
         prev.rank,
         CASE WHEN prev.rank IS NULL THEN NULL ELSE prev.rank - c.rank END,
         CASE
           WHEN (SELECT d FROM base) IS NULL THEN 'none'
           WHEN prev.rank IS NOT NULL THEN 'moved'
           WHEN EXISTS (
             SELECT 1 FROM public.ranking_snapshots s
             WHERE s.list = p_list AND s.player_id = c.player_id AND s.snapshot_date < (SELECT d FROM base)
           ) THEN 're'
           ELSE 'new'
         END,
         (SELECT d FROM base),
         LEAST(c.rank, (SELECT min(s.rank) FROM public.ranking_snapshots s WHERE s.list = p_list AND s.player_id = c.player_id)),
         (SELECT tid FROM base),
         (SELECT tname FROM base)
  FROM cur c
  LEFT JOIN public.ranking_snapshots prev
    ON prev.list = p_list AND prev.player_id = c.player_id AND prev.snapshot_date = (SELECT d FROM base)
$$;

GRANT EXECUTE ON FUNCTION public.ranking_movement(text) TO anon, authenticated;

-- Every player's rank before and after each rating tournament, for one list.
-- "After" is the first snapshot after the last day, or the live ranks until
-- that snapshot is taken. Rows cover everyone ranked on either side, so a
-- player who dropped out of the list keeps a row with rank_after NULL.
-- Feeds the "biggest climbers" line of the results post and the profile's
-- "rank after each tournament" row.
CREATE OR REPLACE FUNCTION public.tournament_rank_changes(p_list text DEFAULT 'overall')
RETURNS TABLE (
  tournament_id uuid, tournament_name text, start_date date, end_date date,
  player_id uuid, rank_before integer, rank_after integer
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH t AS (
    SELECT * FROM public.rated_tournaments() WHERE before_date IS NOT NULL
  ),
  before_ranks AS (
    SELECT t.tournament_id, s.player_id, s.rank
    FROM t
    JOIN public.ranking_snapshots s ON s.list = p_list AND s.snapshot_date = t.before_date
  ),
  after_ranks AS (
    SELECT t.tournament_id, s.player_id, s.rank
    FROM t
    JOIN public.ranking_snapshots s ON s.list = p_list AND s.snapshot_date = t.after_date
    UNION ALL
    SELECT t.tournament_id, c.player_id, c.rank
    FROM t
    CROSS JOIN public.current_club_ranks() c
    WHERE t.after_date IS NULL AND c.list = p_list
  ),
  pairs AS (
    SELECT coalesce(a.tournament_id, b.tournament_id) AS tournament_id,
           coalesce(a.player_id, b.player_id) AS player_id,
           b.rank AS rank_before,
           a.rank AS rank_after
    FROM after_ranks a
    FULL JOIN before_ranks b ON b.tournament_id = a.tournament_id AND b.player_id = a.player_id
  )
  SELECT t.tournament_id, t.name, t.start_date, t.end_date, p.player_id, p.rank_before, p.rank_after
  FROM pairs p
  JOIN t ON t.tournament_id = p.tournament_id
$$;

GRANT EXECUTE ON FUNCTION public.tournament_rank_changes(text) TO anon, authenticated;
