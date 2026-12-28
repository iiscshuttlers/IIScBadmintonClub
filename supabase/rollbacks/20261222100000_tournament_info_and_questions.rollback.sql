-- Rollback for 20261222100000_tournament_info_and_questions.sql.
-- Drops the questions (and their answers) and the tournaments.info column: the
-- organisers' info text is lost, so export it first if it matters:
--   SELECT id, name, info FROM public.tournaments WHERE info IS NOT NULL;
-- Roll back 20261222110000_entries_open_alerts first (it uses tournament_member_alert).
-- Then: npx supabase migration repair --status reverted 20261222100000 --remote --yes
BEGIN;
DROP FUNCTION IF EXISTS public.get_tournament_questions(uuid);
DROP FUNCTION IF EXISTS public.withdraw_tournament_question(uuid);
DROP FUNCTION IF EXISTS public.set_tournament_question_state(uuid, boolean, boolean);
DROP FUNCTION IF EXISTS public.answer_tournament_question(uuid, text, boolean);
DROP FUNCTION IF EXISTS public.ask_tournament_question(uuid, text);
DROP TABLE IF EXISTS public.tournament_questions;
DROP FUNCTION IF EXISTS public.tournament_manager_player_ids(uuid);
DROP FUNCTION IF EXISTS public.tournament_member_alert(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.set_tournament_info(uuid, jsonb);
DROP FUNCTION IF EXISTS public.tournament_info_clean(jsonb);
ALTER TABLE public.tournaments DROP CONSTRAINT IF EXISTS tournaments_info_shape;
ALTER TABLE public.tournaments DROP COLUMN IF EXISTS info;
COMMIT;
