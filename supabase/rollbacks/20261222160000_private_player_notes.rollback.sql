-- Rollback for 20261222160000_private_player_notes.sql.
-- Drops every private note: export them first (Settings -> Download my data)
-- if anyone needs to keep theirs. The app hides the notes when the table is gone.
-- Then: npx supabase migration repair --status reverted 20261222160000 --remote --yes
BEGIN;
DROP TABLE IF EXISTS public.private_player_notes;
DROP FUNCTION IF EXISTS public.private_player_notes_touch();
COMMIT;
