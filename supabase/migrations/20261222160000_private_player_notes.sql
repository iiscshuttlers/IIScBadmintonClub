-- Private notes on other players (feature 23).
--
-- A signed-in member keeps one note per player (up to 1000 characters) that
-- only they can read. The author is their player record; a login whose id
-- differs from its player id is matched by e-mail through is_my_player_id(),
-- as notifications and check-ins already do.
--
-- Deliberately there is NO admin, umpire or official policy: nobody else can
-- read or change a note through the API, site admins included. (The service
-- role bypasses RLS, as for every table; no edge function reads this one.)
-- The table is not in the Realtime publication.
--
-- Notes go with either player (ON DELETE CASCADE): deleting an account
-- removes the notes its owner wrote and every note about them.
--
-- The client treats a missing table (PGRST205 / 42P01) as "feature off", so
-- the app can ship before this migration is applied.
--
-- Rollback: supabase/rollbacks/20261222160000_private_player_notes.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.private_player_notes (
  author_id  uuid NOT NULL,
  player_id  uuid NOT NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT private_player_notes_pkey PRIMARY KEY (author_id, player_id),
  CONSTRAINT private_player_notes_author_fkey
    FOREIGN KEY (author_id) REFERENCES public.players(id) ON DELETE CASCADE,
  CONSTRAINT private_player_notes_player_fkey
    FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE,
  CONSTRAINT private_player_notes_not_self CHECK (author_id <> player_id),
  CONSTRAINT private_player_notes_body_length
    CHECK (char_length(body) <= 1000 AND char_length(btrim(body)) >= 1)
);

-- "Notes about this player" lookups after a player is deleted (cascade).
CREATE INDEX IF NOT EXISTS private_player_notes_player_idx
  ON public.private_player_notes (player_id);

COMMENT ON TABLE public.private_player_notes IS
  'A member''s private notes on other players. Readable and writable only by the author (RLS); no admin access.';

-- Server-set timestamps, so a client can't back-date or forge them.
CREATE OR REPLACE FUNCTION public.private_player_notes_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path = public, pg_temp
AS $function$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.private_player_notes_touch() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS private_player_notes_touch ON public.private_player_notes;
CREATE TRIGGER private_player_notes_touch
  BEFORE INSERT OR UPDATE ON public.private_player_notes
  FOR EACH ROW EXECUTE FUNCTION public.private_player_notes_touch();

ALTER TABLE public.private_player_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.private_player_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.private_player_notes TO authenticated;
GRANT ALL ON TABLE public.private_player_notes TO service_role;

-- One owner-only policy for every command. No other policy may be added.
DROP POLICY IF EXISTS private_player_notes_owner ON public.private_player_notes;
CREATE POLICY private_player_notes_owner ON public.private_player_notes
  FOR ALL TO authenticated
  USING (author_id = (SELECT auth.uid()) OR public.is_my_player_id(author_id))
  WITH CHECK (author_id = (SELECT auth.uid()) OR public.is_my_player_id(author_id));

COMMIT;
