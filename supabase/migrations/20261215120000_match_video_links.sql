-- "Watch" links on tournament matches.
--
-- tournament_matches.video_url already exists (it is publicly readable with
-- the match). This adds one audited way to set or clear it: the tournament's
-- managers (admins, creator, ORGANIZER officials) link a YouTube video to a
-- finished or live match. Only YouTube watch/live/short/youtu.be links with
-- an 11-character video id are accepted; NULL clears the link.
--
-- Rollback: supabase/rollbacks/20261215120000_match_video_links.rollback.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.set_match_video(p_match_id uuid, p_video_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_m public.tournament_matches%ROWTYPE;
  v_url text := NULLIF(btrim(COALESCE(p_video_url, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_m FROM public.tournament_matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.is_tournament_manager(v_m.tournament_id) THEN
    RAISE EXCEPTION 'Only the tournament''s organisers can link videos' USING ERRCODE = '42501';
  END IF;
  IF v_url IS NOT NULL AND v_url !~ '^https://(www\.|m\.)?(youtube\.com/(watch\?(.*&)?v=|live/|shorts/)|youtu\.be/)[A-Za-z0-9_-]{11}([?&#][^\s]*)?$' THEN
    RAISE EXCEPTION 'Use a YouTube link' USING ERRCODE = '22023';
  END IF;
  UPDATE public.tournament_matches SET video_url = v_url WHERE id = p_match_id;
  RETURN jsonb_build_object('match_id', p_match_id, 'video_url', v_url);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_match_video(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_match_video(uuid, text) TO authenticated, service_role;

COMMIT;
