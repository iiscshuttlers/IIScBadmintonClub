-- Remove dummy guest players (e.g. "Deepak Sharma (Guest)", ELO 1200, nothing linked).
-- Run in Supabase Dashboard -> SQL Editor, one step at a time.
--
-- SAFETY: a guest is only a candidate when NOTHING points at it. Guest partners
-- created by in-app registration, entries in upcoming draws, entry claims,
-- partner requests, waitlists etc. all reference players.id, so they are kept.
-- STEP 0 collects every referenced player id: through real foreign keys, and
-- through any uuid column whose name looks like a player id (tournament_matches
-- player1_id..player4_id, participant player/partner ids) even without a key.

-- STEP 0: collect referenced player ids (session-local temp table).
DROP TABLE IF EXISTS pg_temp._referenced_players;
CREATE TEMP TABLE _referenced_players (id uuid PRIMARY KEY);

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    -- Columns with a foreign key to players(id)
    SELECT DISTINCT ns.nspname AS sch, cl.relname AS tbl, att.attname AS col
      FROM pg_constraint con
      JOIN pg_class cl ON cl.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
     WHERE con.contype = 'f'
       AND con.confrelid = 'public.players'::regclass
       AND cl.relname <> 'players'
    UNION
    -- uuid columns named like a player reference, keyed or not
    SELECT c.table_schema, c.table_name, c.column_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
     WHERE c.table_schema = 'public'
       AND c.data_type = 'uuid'
       AND c.table_name <> 'players'
       AND c.table_name NOT LIKE '\_backup%'
       AND (c.column_name ~ '(player|partner|guest|captain|winner|loser|umpire|official|member)' )
  LOOP
    EXECUTE format(
      'INSERT INTO _referenced_players SELECT DISTINCT %I FROM %I.%I WHERE %I IS NOT NULL ON CONFLICT DO NOTHING',
      r.col, r.sch, r.tbl, r.col);
  END LOOP;
END $$;

-- STEP 1: PREVIEW. Guests nothing points at. Check this list by eye.
SELECT p.id, p.full_name, p.email, p.elo_rating, p.created_at, p.created_by
  FROM public.players p
 WHERE p.is_guest = true
   AND NOT EXISTS (SELECT 1 FROM _referenced_players r WHERE r.id = p.id)
 ORDER BY p.created_at;

-- STEP 2: BACKUP those rows (so this can be undone). Run in the same session as STEP 0.
CREATE TABLE IF NOT EXISTS public._backup_dummy_guests_20261214 AS
SELECT p.* FROM public.players p
 WHERE p.is_guest = true
   AND NOT EXISTS (SELECT 1 FROM _referenced_players r WHERE r.id = p.id);
SELECT count(*) FROM public._backup_dummy_guests_20261214;

-- STEP 3: DELETE. Only the backed-up guests; anything referenced is untouched.
-- If STEP 1 showed a real guest you want to keep, add:  AND p.id <> '<their id>'
DELETE FROM public.players p
 WHERE p.is_guest = true
   AND p.id IN (SELECT id FROM public._backup_dummy_guests_20261214)
   AND NOT EXISTS (SELECT 1 FROM _referenced_players r WHERE r.id = p.id);

-- UNDO (only if needed):
-- INSERT INTO public.players SELECT * FROM public._backup_dummy_guests_20261214;
-- Once you're happy:  DROP TABLE public._backup_dummy_guests_20261214;
