-- Tournament sponsors.
--
-- Organisers (public.is_tournament_manager: site admins, the creator and
-- ORGANIZER officials) list a tournament's sponsors: a name, an optional
-- label ("Title sponsor"), an optional website and an optional logo, in the
-- order they choose. The app shows them calmly on the public tournament page,
-- the TV and venue screens, certificates, recaps, print-outs and the prize
-- ceremony. No rows means nothing is shown anywhere.
--
-- Logos live in the public storage bucket `tournament_sponsors`, under
-- `<tournament id>/<file>`. Anyone can open a logo by its public URL; only
-- the tournament's managers can upload, replace or delete one. There is no
-- public SELECT policy on storage.objects, so nobody can list the bucket.
--
-- Rollback: supabase/rollbacks/20261222140000_tournament_sponsors.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.tournament_sponsors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  name text NOT NULL,
  label text,
  website_url text,
  logo_path text,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tournament_sponsors_name_len CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT tournament_sponsors_label_len CHECK (label IS NULL OR char_length(label) <= 40),
  CONSTRAINT tournament_sponsors_website CHECK (
    website_url IS NULL
    OR (char_length(website_url) <= 300 AND website_url ~* '^https?://[^[:space:]<>"]+$')
  ),
  -- A logo must sit in this tournament's own folder of the bucket.
  CONSTRAINT tournament_sponsors_logo_path CHECK (
    logo_path IS NULL
    OR (char_length(logo_path) <= 200 AND split_part(logo_path, '/', 1) = tournament_id::text)
  )
);

CREATE INDEX IF NOT EXISTS tournament_sponsors_tournament_idx
  ON public.tournament_sponsors (tournament_id, sort_order);

CREATE OR REPLACE FUNCTION public.touch_tournament_sponsor()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

-- Trigger-only; never called directly.
REVOKE ALL ON FUNCTION public.touch_tournament_sponsor() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS tournament_sponsors_touch ON public.tournament_sponsors;
CREATE TRIGGER tournament_sponsors_touch
  BEFORE UPDATE ON public.tournament_sponsors
  FOR EACH ROW EXECUTE FUNCTION public.touch_tournament_sponsor();

ALTER TABLE public.tournament_sponsors ENABLE ROW LEVEL SECURITY;

-- Everyone (signed out too) sees the sponsors of a public tournament.
DROP POLICY IF EXISTS tournament_sponsors_public_read ON public.tournament_sponsors;
CREATE POLICY tournament_sponsors_public_read ON public.tournament_sponsors
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.tournaments t
     WHERE t.id = tournament_sponsors.tournament_id
       AND t.status <> ALL (ARRAY['draft'::text, 'deleted'::text])));

-- Managers read (drafts included) and change their tournament's sponsors.
DROP POLICY IF EXISTS tournament_sponsors_manager_all ON public.tournament_sponsors;
CREATE POLICY tournament_sponsors_manager_all ON public.tournament_sponsors
  FOR ALL TO authenticated
  USING (public.is_tournament_manager(tournament_id))
  WITH CHECK (public.is_tournament_manager(tournament_id));

REVOKE ALL ON public.tournament_sponsors FROM anon;
GRANT SELECT ON public.tournament_sponsors TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tournament_sponsors TO authenticated;

-- ── Logo storage ────────────────────────────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('tournament_sponsors', 'tournament_sponsors', true, 1048576,
        ARRAY['image/webp', 'image/png', 'image/jpeg'])
ON CONFLICT (id) DO UPDATE
  SET public = true,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- The tournament a logo object belongs to: its first folder, when that is a
-- UUID; NULL otherwise (then only site admins pass is_tournament_manager).
CREATE OR REPLACE FUNCTION public.sponsor_logo_tournament_id(p_name text)
 RETURNS uuid
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
           WHEN split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           THEN split_part(p_name, '/', 1)::uuid
         END;
$function$;

REVOKE ALL ON FUNCTION public.sponsor_logo_tournament_id(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sponsor_logo_tournament_id(text) TO authenticated, service_role;

-- Storage needs SELECT as well as INSERT/UPDATE/DELETE to replace or remove
-- an object; public reads go through the public URL and need no policy.
DROP POLICY IF EXISTS "Tournament sponsor logos manager read" ON storage.objects;
CREATE POLICY "Tournament sponsor logos manager read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'tournament_sponsors'
         AND public.is_tournament_manager(public.sponsor_logo_tournament_id(name)));

DROP POLICY IF EXISTS "Tournament sponsor logos manager insert" ON storage.objects;
CREATE POLICY "Tournament sponsor logos manager insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'tournament_sponsors'
              AND public.is_tournament_manager(public.sponsor_logo_tournament_id(name)));

DROP POLICY IF EXISTS "Tournament sponsor logos manager update" ON storage.objects;
CREATE POLICY "Tournament sponsor logos manager update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'tournament_sponsors'
         AND public.is_tournament_manager(public.sponsor_logo_tournament_id(name)))
  WITH CHECK (bucket_id = 'tournament_sponsors'
              AND public.is_tournament_manager(public.sponsor_logo_tournament_id(name)));

DROP POLICY IF EXISTS "Tournament sponsor logos manager delete" ON storage.objects;
CREATE POLICY "Tournament sponsor logos manager delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'tournament_sponsors'
         AND public.is_tournament_manager(public.sponsor_logo_tournament_id(name)));

COMMIT;
