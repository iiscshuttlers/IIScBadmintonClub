-- Rollback for 20261214120000_rank_movement_per_tournament.sql: prod's
-- ranking_movement(text) from before it (pg_get_functiondef, 21 Dec 2026),
-- its grants, and the two new functions dropped. Clients tolerate the missing
-- columns and functions (they show no tournament name / rank history).

BEGIN;

DROP FUNCTION IF EXISTS public.tournament_rank_changes(text);
DROP FUNCTION IF EXISTS public.ranking_movement(text);
CREATE OR REPLACE FUNCTION public.ranking_movement(p_list text DEFAULT 'overall'::text)
 RETURNS TABLE(player_id uuid, rank integer, previous_rank integer, delta integer, status text, since date, peak_rank integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH base AS (
    SELECT max(snapshot_date) AS d
    FROM public.ranking_snapshots
    WHERE list = p_list AND snapshot_date <= ((now() AT TIME ZONE 'Asia/Kolkata')::date - 6)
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
         LEAST(c.rank, (SELECT min(s.rank) FROM public.ranking_snapshots s WHERE s.list = p_list AND s.player_id = c.player_id))
  FROM cur c
  LEFT JOIN public.ranking_snapshots prev
    ON prev.list = p_list AND prev.player_id = c.player_id AND prev.snapshot_date = (SELECT d FROM base)
$function$;

GRANT EXECUTE ON FUNCTION public.ranking_movement(text) TO anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.rated_tournaments();

COMMIT;
