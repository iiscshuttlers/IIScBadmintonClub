-- Court problem reports (Club → Courts → "Report a problem").
--
-- A signed-in member picks a court (or "Venue / other"), describes the problem
-- (5 to 500 characters) and may add one photo. Every admin is told in-app and
-- by push. Admins mark a report "Fixed" (the reporter gets an in-app + push
-- alert) or "Not a problem" (the reporter gets a quiet in-app note, no push).
-- Members see every open report, so they don't report the same thing twice.
-- Visitors (signed out) see nothing: all reads and writes go through the
-- functions below, none of which anon may call.
--
-- Limits: at most 3 open reports per member at once.
--
-- Photos live in the private storage bucket "court-reports" under
-- <auth uid>/<file>. Members may upload only into their own folder; signed-in
-- members may view them (signed URLs); the uploader and admins may delete.
--
-- Runs after 20261221120000 (notification_queue.link / in_app_sent).
-- Rollback: supabase/rollbacks/20261222170000_court_problem_reports.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.court_problem_reports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Court number; NULL = "Venue / other" (lights, nets, washrooms, the hall).
  court           smallint CHECK (court IS NULL OR court BETWEEN 1 AND 12),
  description     text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 5 AND 500),
  -- Object name in the court-reports bucket: <auth uid>/<file name>.
  photo_path      text CHECK (photo_path IS NULL OR photo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'),
  reported_by     uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixed', 'not_a_problem')),
  resolved_by     uuid,
  resolved_at     timestamptz,
  resolution_note text CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 300),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS court_problem_reports_status_idx
  ON public.court_problem_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS court_problem_reports_reporter_open_idx
  ON public.court_problem_reports (reported_by) WHERE status = 'open';

-- No direct access: every read and write goes through the functions below.
ALTER TABLE public.court_problem_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.court_problem_reports FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.court_problem_reports TO service_role;

-- ---------- storage: one photo per report ----------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('court-reports', 'court-reports', false, 3145728,
        ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- At most 5 photos a day per login, so nobody can fill the bucket with files
-- that were never attached to a report. Runs as the owner so it can count
-- the caller's own objects whatever the read policy says.
CREATE OR REPLACE FUNCTION public.court_report_upload_allowed()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL
     AND (SELECT count(*)
            FROM storage.objects o
           WHERE o.bucket_id = 'court-reports'
             AND (storage.foldername(o.name))[1] = auth.uid()::text
             AND o.created_at > now() - interval '1 day') < 5;
$function$;
REVOKE ALL ON FUNCTION public.court_report_upload_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.court_report_upload_allowed() TO authenticated, service_role;

DROP POLICY IF EXISTS "court_reports_photo_upload_own" ON storage.objects;
CREATE POLICY "court_reports_photo_upload_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'court-reports'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.court_report_upload_allowed())
  );

-- Photos are for the reporter and the admins only: the object name starts
-- with the reporter's login id, so other members never get names or listings.
DROP POLICY IF EXISTS "court_reports_photo_member_read" ON storage.objects;
DROP POLICY IF EXISTS "court_reports_photo_read_own_or_admin" ON storage.objects;
CREATE POLICY "court_reports_photo_read_own_or_admin" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'court-reports'
    AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text
         OR (SELECT public.is_admin_or_master()))
  );

DROP POLICY IF EXISTS "court_reports_photo_delete_own_or_admin" ON storage.objects;
CREATE POLICY "court_reports_photo_delete_own_or_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'court-reports'
    AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text
         OR (SELECT public.is_admin_or_master()))
  );

-- ---------- helpers ----------
-- In-app notice, plus a push unless p_push is false (the queue row carries the
-- link and says the bell entry already exists).
CREATE OR REPLACE FUNCTION public.court_report_notify(p_who uuid, p_title text, p_body text, p_link text, p_push boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_who IS NULL THEN
    RETURN;
  END IF;
  BEGIN
    INSERT INTO public.notifications (user_id, title, message, type, link, is_read)
    VALUES (p_who, p_title, p_body, 'court_report', p_link, false);
    IF p_push THEN
      INSERT INTO public.notification_queue (player_id, title, body, link, in_app_sent)
      VALUES (p_who, p_title, p_body, p_link, true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'court report notification failed for %: %', p_who, SQLERRM;
  END;
END;
$function$;

-- Everyone who passes is_admin_or_master(), as player ids (notices reference
-- players): players with an admin role, and the master admins' profiles.
CREATE OR REPLACE FUNCTION public.court_report_admin_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT DISTINCT p.id
    FROM public.players p
   WHERE p.role IN ('admin', 'master_admin')
      OR lower(p.email) IN ('raja79sharma@gmail.com', 'iiscbadmintonclub@gmail.com')
      OR lower(p.iisc_email) IN ('raja79sharma@gmail.com', 'iiscbadmintonclub@gmail.com');
$function$;

CREATE OR REPLACE FUNCTION public.court_report_place(p_court integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN p_court IS NULL THEN 'Venue / other' ELSE 'Court ' || p_court END;
$function$;

-- One report as JSON. Admins also get the reporter's name; members only learn
-- whether a report is their own. The photo path names the reporter's login,
-- so only admins and the reporter get it (others see the text only).
CREATE OR REPLACE FUNCTION public.court_report_json(p_r public.court_problem_reports, p_admin boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'id', p_r.id,
    'court', p_r.court,
    'description', p_r.description,
    'photo_path', CASE WHEN p_admin OR public.is_my_player_id(p_r.reported_by) THEN p_r.photo_path END,
    'status', p_r.status,
    'mine', public.is_my_player_id(p_r.reported_by),
    'reporter_name', CASE WHEN p_admin THEN (SELECT full_name FROM public.players WHERE id = p_r.reported_by) END,
    'resolution_note', p_r.resolution_note,
    'resolved_at', p_r.resolved_at,
    'created_at', p_r.created_at);
$function$;

-- ---------- report ----------
CREATE OR REPLACE FUNCTION public.report_court_problem(
  p_player_id uuid,
  p_court integer,
  p_description text,
  p_photo_path text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_text text := btrim(COALESCE(p_description, ''));
  v_photo text := NULLIF(btrim(COALESCE(p_photo_path, '')), '');
  v_open integer;
  v_id uuid;
  v_name text;
  v_who uuid;
  v_place text := public.court_report_place(p_court);
BEGIN
  IF auth.uid() IS NULL OR p_player_id IS NULL OR NOT public.is_my_player_id(p_player_id)
     OR NOT EXISTS (SELECT 1 FROM public.players WHERE id = p_player_id) THEN
    RAISE EXCEPTION 'Sign in to report a problem' USING ERRCODE = '42501';
  END IF;
  IF p_court IS NOT NULL AND p_court NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'Pick a court' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_text) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'Describe the problem (5 to 500 characters)' USING ERRCODE = '22023';
  END IF;
  IF v_photo IS NOT NULL THEN
    -- Only a photo this login uploaded to its own folder.
    IF split_part(v_photo, '/', 1) <> auth.uid()::text
       OR v_photo !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'
       OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'court-reports' AND o.name = v_photo) THEN
      RAISE EXCEPTION 'The photo did not upload; try again or send it without one' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- One at a time per member, so two taps can't slip past the limit.
  PERFORM pg_advisory_xact_lock(hashtext('court_problem_reports:' || p_player_id::text));
  SELECT count(*) INTO v_open FROM public.court_problem_reports WHERE reported_by = p_player_id AND status = 'open';
  IF v_open >= 3 THEN
    RAISE EXCEPTION 'You already have 3 open reports; an admin will look at them soon' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.court_problem_reports (court, description, photo_path, reported_by)
  VALUES (p_court, v_text, v_photo, p_player_id)
  RETURNING id INTO v_id;

  SELECT full_name INTO v_name FROM public.players WHERE id = p_player_id;
  FOR v_who IN SELECT public.court_report_admin_ids() LOOP
    CONTINUE WHEN v_who = p_player_id;
    PERFORM public.court_report_notify(v_who,
      'Court problem: ' || v_place,
      format('%s: %s%s', COALESCE(v_name, 'A member'), left(v_text, 200),
             CASE WHEN v_photo IS NULL THEN '' ELSE ' (photo attached)' END),
      '/admin#court_reports');
  END LOOP;
  RETURN jsonb_build_object('id', v_id);
END;
$function$;

-- ---------- close (admins) ----------
CREATE OR REPLACE FUNCTION public.resolve_court_problem_report(p_report_id uuid, p_fixed boolean, p_note text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_r public.court_problem_reports%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_place text;
BEGIN
  IF NOT public.is_admin_or_master() THEN
    RAISE EXCEPTION 'Only admins can close a court report' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN
    RAISE EXCEPTION 'Keep the note under 300 characters' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_r FROM public.court_problem_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_r.status <> 'open' THEN
    RETURN;
  END IF;
  UPDATE public.court_problem_reports
     SET status = CASE WHEN p_fixed THEN 'fixed' ELSE 'not_a_problem' END,
         resolved_by = auth.uid(), resolved_at = now(), resolution_note = v_note
   WHERE id = p_report_id;

  v_place := public.court_report_place(v_r.court);
  IF p_fixed THEN
    PERFORM public.court_report_notify(v_r.reported_by,
      'Fixed: ' || v_place,
      format('Thanks for reporting "%s". It has been fixed.%s', left(v_r.description, 120),
             CASE WHEN v_note IS NULL THEN '' ELSE ' ' || v_note END),
      '/club?tab=facilities');
  ELSE
    -- A quiet note in the bell, no push.
    PERFORM public.court_report_notify(v_r.reported_by,
      'Court report closed: ' || v_place,
      format('An admin checked "%s" and found nothing to fix.%s', left(v_r.description, 120),
             CASE WHEN v_note IS NULL THEN '' ELSE ' ' || v_note END),
      '/club?tab=facilities', false);
  END IF;
END;
$function$;

-- ---------- read ----------
-- Members: every open report, plus their own closed in the last 14 days.
-- Admins: every open report, plus (p_include_closed) those closed in the last 60 days.
CREATE OR REPLACE FUNCTION public.list_court_problem_reports(p_include_closed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_admin boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('is_admin', false, 'reports', '[]'::jsonb);
  END IF;
  v_admin := public.is_admin_or_master();
  RETURN jsonb_build_object(
    'is_admin', v_admin,
    'reports', COALESCE((
      SELECT jsonb_agg(public.court_report_json(r, v_admin) ORDER BY (r.status = 'open') DESC, r.created_at DESC)
        FROM public.court_problem_reports r
       WHERE r.status = 'open'
          OR (v_admin AND p_include_closed AND r.resolved_at > now() - interval '60 days')
          OR (public.is_my_player_id(r.reported_by) AND r.resolved_at > now() - interval '14 days')), '[]'::jsonb));
END;
$function$;

-- ---------- grants ----------
REVOKE ALL ON FUNCTION public.court_report_notify(uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.court_report_admin_ids() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.court_report_place(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.court_report_json(public.court_problem_reports, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.report_court_problem(uuid, integer, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_court_problem_report(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_court_problem_reports(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_court_problem(uuid, integer, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_court_problem_report(uuid, boolean, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_court_problem_reports(boolean) TO authenticated, service_role;

COMMIT;
