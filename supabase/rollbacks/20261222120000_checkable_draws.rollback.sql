-- Rollback of 20261222120000_checkable_draws.sql.
-- Drops the draw log and its functions. Seeds written by saved random draws
-- stay as they are (they are ordinary seeds); only the record of how they were
-- drawn goes. Export the log first if it may be needed:
--   COPY (SELECT * FROM public.tournament_draw_records) TO STDOUT WITH CSV HEADER;
-- Then: npx supabase migration repair --status reverted 20261222120000 --remote --yes

BEGIN;

DROP FUNCTION IF EXISTS public.save_random_draw(uuid, uuid[]);
DROP FUNCTION IF EXISTS public.start_random_draw(uuid, text, uuid[]);
DROP FUNCTION IF EXISTS public.fair_draw_shuffle(uuid[], bigint);
DROP FUNCTION IF EXISTS public.draw_movable_ids(uuid, text);
DROP FUNCTION IF EXISTS public.draw_category_started(uuid, text);
DROP FUNCTION IF EXISTS public.draw_is_bye_label(text);
DROP FUNCTION IF EXISTS public.draw_published_seed_count(integer);

DROP POLICY IF EXISTS tdr_manager_read ON public.tournament_draw_records;
DROP POLICY IF EXISTS tdr_public_read ON public.tournament_draw_records;
DROP TABLE IF EXISTS public.tournament_draw_records;

COMMIT;
