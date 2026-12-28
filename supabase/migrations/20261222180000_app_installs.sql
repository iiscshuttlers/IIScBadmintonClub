-- Which app version each install runs.
--
-- The app reports itself on start and after sign-in, at most once a day per
-- install unless its version or signed-in member changed: a random install id
-- kept on the device, the platform (android / web), the version name and build
-- number, and the signed-in member. One upsert, record_app_install.
-- Only signed-in sessions report: an anonymous endpoint could be flooded with
-- made-up installs (and its rate cap used to block real ones), so signed-out
-- installs are not counted. No IP or device details are kept.
--
-- Admins read app_install_summary: installs per version over the last N days,
-- push tokens alongside, and the members still on a build below X. That last
-- number decides when the parked contact-columns restriction
-- (20261113180000_restrict_player_contact_columns) can ship again. Builds
-- released before this (4.40 and older) never report.
--
-- Rollback: supabase/rollbacks/20261222180000_app_installs.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.app_installs (
  install_id   uuid PRIMARY KEY,
  platform     text NOT NULL CHECK (platform IN ('android', 'web')),
  version_name text CHECK (version_name IS NULL OR char_length(version_name) <= 20),
  build        integer CHECK (build IS NULL OR build BETWEEN 1 AND 1000000),
  -- The last member signed in on this install (kept when they sign out).
  player_id    uuid REFERENCES public.players(id) ON DELETE SET NULL,
  -- Whether the latest report came from a signed-in session.
  signed_in    boolean NOT NULL DEFAULT false,
  -- The login that first recorded this install (bounds how many one login adds).
  recorded_by  uuid,
  first_seen   timestamptz NOT NULL DEFAULT now(),
  last_seen    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS app_installs_last_seen_idx ON public.app_installs (last_seen DESC);
CREATE INDEX IF NOT EXISTS app_installs_player_idx ON public.app_installs (player_id) WHERE player_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS app_installs_first_seen_idx ON public.app_installs (first_seen DESC);
CREATE INDEX IF NOT EXISTS app_installs_recorded_by_idx ON public.app_installs (recorded_by, first_seen DESC);

-- No direct access: written by record_app_install, read by app_install_summary.
ALTER TABLE public.app_installs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_installs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.app_installs TO service_role;

CREATE OR REPLACE FUNCTION public.record_app_install(
  p_install_id uuid,
  p_platform text,
  p_version_name text DEFAULT NULL,
  p_build integer DEFAULT NULL,
  p_player_id uuid DEFAULT NULL
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_signed_in boolean := auth.uid() IS NOT NULL;
  v_name text := NULLIF(btrim(COALESCE(p_version_name, '')), '');
  v_build integer := CASE WHEN p_build BETWEEN 1 AND 1000000 THEN p_build END;
  v_player uuid;
BEGIN
  IF p_install_id IS NULL OR p_platform IS NULL OR p_platform NOT IN ('android', 'web') THEN
    RETURN;
  END IF;
  -- Signed-in sessions only (anon has no EXECUTE either).
  IF NOT v_signed_in THEN
    RETURN;
  END IF;
  IF v_name IS NOT NULL AND (char_length(v_name) > 20 OR v_name !~ '^[0-9A-Za-z._-]+$') THEN
    v_name := NULL;
  END IF;
  IF v_signed_in AND p_player_id IS NOT NULL AND public.is_my_player_id(p_player_id)
     AND EXISTS (SELECT 1 FROM public.players WHERE id = p_player_id) THEN
    v_player := p_player_id;
  END IF;
  -- Bound the table: one login adds at most 5 new installs a day. The lock
  -- makes the count and the insert one step for that login.
  PERFORM pg_advisory_xact_lock(hashtext('app_install:' || auth.uid()::text));
  IF NOT EXISTS (SELECT 1 FROM public.app_installs WHERE install_id = p_install_id)
     AND (SELECT count(*) FROM public.app_installs
           WHERE recorded_by = auth.uid() AND first_seen > now() - interval '1 day') >= 5 THEN
    RETURN;
  END IF;

  INSERT INTO public.app_installs AS a (install_id, platform, version_name, build, player_id, signed_in, recorded_by)
  VALUES (p_install_id, p_platform, v_name, v_build, v_player, v_signed_in, auth.uid())
  ON CONFLICT (install_id) DO UPDATE
     SET platform = EXCLUDED.platform,
         version_name = EXCLUDED.version_name,
         build = EXCLUDED.build,
         player_id = COALESCE(EXCLUDED.player_id, a.player_id),
         signed_in = EXCLUDED.signed_in,
         last_seen = now()
   WHERE a.last_seen < now() - interval '10 minutes'
      OR a.platform IS DISTINCT FROM EXCLUDED.platform
      OR a.version_name IS DISTINCT FROM EXCLUDED.version_name
      OR a.build IS DISTINCT FROM EXCLUDED.build
      OR a.signed_in IS DISTINCT FROM EXCLUDED.signed_in
      OR (EXCLUDED.player_id IS NOT NULL AND a.player_id IS DISTINCT FROM EXCLUDED.player_id);
END;
$function$;

-- Admins: installs per version seen in the last p_days days, push tokens
-- alongside, and who is still on a build below p_below_build.
CREATE OR REPLACE FUNCTION public.app_install_summary(p_below_build integer DEFAULT 440, p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
  v_below integer := LEAST(GREATEST(COALESCE(p_below_build, 440), 1), 1000000);
  v_since timestamptz;
BEGIN
  IF NOT public.is_admin_or_master() THEN
    RAISE EXCEPTION 'Only admins can see app installs' USING ERRCODE = '42501';
  END IF;
  v_since := now() - make_interval(days => v_days);

  RETURN jsonb_build_object(
    'days', v_days,
    'below_build', v_below,
    'versions', COALESCE((
      SELECT jsonb_agg(to_jsonb(v) ORDER BY v.build DESC NULLS LAST, v.platform, v.version_name)
        FROM (
          SELECT a.platform, a.version_name, a.build,
                 count(*)::integer AS installs,
                 count(*) FILTER (WHERE NOT a.signed_in)::integer AS signed_out,
                 count(DISTINCT a.player_id)::integer AS members,
                 max(a.last_seen) AS last_seen
            FROM public.app_installs a
           WHERE a.last_seen >= v_since
           GROUP BY a.platform, a.version_name, a.build
        ) v), '[]'::jsonb),
    'totals', (
      SELECT jsonb_build_object(
               'installs', count(*),
               'android', count(*) FILTER (WHERE a.platform = 'android'),
               'web', count(*) FILTER (WHERE a.platform = 'web'),
               'signed_out_android', count(*) FILTER (WHERE a.platform = 'android' AND NOT a.signed_in),
               'members', count(DISTINCT a.player_id))
        FROM public.app_installs a
       WHERE a.last_seen >= v_since),
    'push_tokens', (
      SELECT jsonb_build_object(
               'total', count(*),
               'android', count(*) FILTER (WHERE lower(COALESCE(t.platform, '')) = 'android'),
               'refreshed', count(*) FILTER (WHERE t.updated_at >= v_since),
               'members', count(DISTINCT t.user_id))
        FROM public.user_push_tokens t),
    -- A member counts when any of their installs seen in the window is below
    -- the build (one old phone is enough to break on an old-client change).
    'below_members', COALESCE((
      SELECT jsonb_agg(to_jsonb(b) ORDER BY b.last_seen DESC)
        FROM (
          SELECT DISTINCT ON (a.player_id)
                 a.player_id, p.full_name AS name, a.platform, a.version_name, a.build, a.last_seen
            FROM public.app_installs a
            JOIN public.players p ON p.id = a.player_id
           WHERE a.last_seen >= v_since AND a.build IS NOT NULL AND a.build < v_below
           ORDER BY a.player_id, a.build ASC, a.last_seen DESC
        ) b), '[]'::jsonb),
    'below_signed_out', (
      SELECT count(*)
        FROM public.app_installs a
       WHERE a.last_seen >= v_since AND a.player_id IS NULL AND a.build IS NOT NULL AND a.build < v_below));
END;
$function$;

-- Signed-in members only: no anon EXECUTE on either function.
REVOKE ALL ON FUNCTION public.record_app_install(uuid, text, text, integer, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_install_summary(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_app_install(uuid, text, text, integer, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_install_summary(integer, integer) TO authenticated, service_role;

COMMIT;
