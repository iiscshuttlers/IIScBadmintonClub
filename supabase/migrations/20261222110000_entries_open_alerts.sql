-- "Tell me when entries open."
--
-- For a tournament with in-app registration (require_app_registration on, not
-- a TEAM event, status upcoming/active) whose entries haven't opened yet, a
-- signed-in member asks for an alert. A cron job every 5 minutes then sends,
-- in-app + push, exactly once each:
--   1. "Entries are open" when the first category opens (to everyone waiting
--      who isn't entered already);
--   2. one reminder about 24 hours before entries close (a category is
--      "closing soon") to those who still have no entry or waitlist place.
--      Not sent when the opening alert went out less than 12 hours earlier.
-- What was sent is stamped on the subscription row (opened_sent_at,
-- closing_sent_at). Tournament managers see how many people are waiting.
--
-- The tournament-level window comes from the per-category rule
-- registration_category_state (twin of client lib/registration/window.ts);
-- tournament_entries_window is the twin of summariseEntryWindows() in
-- client/src/lib/registration/entryAlerts.ts.
--
-- Needs 20261222100000_tournament_info_and_questions (tournament_member_alert).
-- Rollback: supabase/rollbacks/20261222110000_entries_open_alerts.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.tournament_entry_alerts (
  tournament_id   uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  player_id       uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  opened_sent_at  timestamptz,
  closing_sent_at timestamptz,
  PRIMARY KEY (tournament_id, player_id)
);
CREATE INDEX IF NOT EXISTS tournament_entry_alerts_pending_idx
  ON public.tournament_entry_alerts (tournament_id) WHERE closing_sent_at IS NULL;

-- No direct access: the functions below read and write it.
ALTER TABLE public.tournament_entry_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournament_entry_alerts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.tournament_entry_alerts TO service_role;

-- Tournament-level entries window from its categories:
--   state        hidden | not_open | open | closed
--   opens_at     earliest opening among categories not open yet
--   closes_at    earliest deadline among open categories
--   closing_at   earliest deadline among categories closing within 24 h
--   closing_soon some open category closes within 24 h
CREATE OR REPLACE FUNCTION public.tournament_entries_window(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH c AS (
    SELECT public.registration_category_state(
             t.require_app_registration, t.format_family, t.status,
             t.registration_opens_at, t.form_close_date,
             s.opens_at, s.closes_at, s.locked_at,
             public.reg_category_has_draw(t.id, cat.name), now()) AS state,
           COALESCE(s.opens_at, t.registration_opens_at) AS opens_at,
           COALESCE(s.closes_at, t.form_close_date) AS closes_at
      FROM public.tournaments t
      CROSS JOIN LATERAL unnest(COALESCE(t.categories, ARRAY[]::text[])) AS cat(name)
      LEFT JOIN public.tournament_category_settings s
        ON s.tournament_id = t.id AND s.category = cat.name
     WHERE t.id = p_tournament_id
  )
  SELECT jsonb_build_object(
    'state', CASE
               WHEN EXISTS (SELECT 1 FROM c WHERE c.state IN ('open', 'closing_soon')) THEN 'open'
               WHEN EXISTS (SELECT 1 FROM c WHERE c.state = 'not_open') THEN 'not_open'
               WHEN EXISTS (SELECT 1 FROM c WHERE c.state = 'locked') THEN 'closed'
               ELSE 'hidden' END,
    'opens_at', (SELECT min(c.opens_at) FROM c WHERE c.state = 'not_open'),
    'closes_at', (SELECT min(c.closes_at) FROM c WHERE c.state IN ('open', 'closing_soon')),
    'closing_at', (SELECT min(c.closes_at) FROM c WHERE c.state = 'closing_soon'),
    'closing_soon', EXISTS (SELECT 1 FROM c WHERE c.state = 'closing_soon'));
$function$;

-- "Tue 5 Jan, 6 pm" / "Tue 5 Jan, 6:30 pm" in IST, like formatIST in
-- supabase/functions/_shared/registrationMessages.ts.
CREATE OR REPLACE FUNCTION public.entry_alert_time_label(p_at timestamptz)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT to_char(l, 'Dy FMDD Mon') || ', '
      || CASE WHEN to_char(l, 'MI') = '00' THEN to_char(l, 'FMHH12') ELSE to_char(l, 'FMHH12:MI') END
      || ' ' || lower(to_char(l, 'AM'))
    FROM (SELECT p_at AT TIME ZONE 'Asia/Kolkata' AS l) x;
$function$;

-- Entered (as player or partner) or on the waitlist.
CREATE OR REPLACE FUNCTION public.entry_alert_has_entry(p_tournament_id uuid, p_player_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.tournament_participants tp
                  WHERE tp.tournament_id = p_tournament_id
                    AND (tp.player_id = p_player_id OR tp.partner_id = p_player_id))
      OR EXISTS (SELECT 1 FROM public.tournament_waitlist w
                  WHERE w.tournament_id = p_tournament_id
                    AND (w.player_id = p_player_id OR w.partner_id = p_player_id));
$function$;

-- The viewer's subscription; managers also get how many are waiting.
-- Signed-out visitors may call it (it answers "not subscribed" without
-- reading anything), so the page can tell the feature is there and offer
-- "Sign in to get an alert".
CREATE OR REPLACE FUNCTION public.entry_open_alert_state(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid;
  v_manage boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('subscribed', false, 'can_manage', false, 'waiting', NULL, 'alerted', NULL);
  END IF;
  v_me := public.resolve_my_player_id();
  v_manage := public.is_tournament_manager(p_tournament_id);
  RETURN jsonb_build_object(
    'subscribed', v_me IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.tournament_entry_alerts a
        WHERE a.tournament_id = p_tournament_id AND a.player_id = v_me),
    'can_manage', v_manage,
    'waiting', CASE WHEN v_manage THEN (
       SELECT count(*) FROM public.tournament_entry_alerts a
        WHERE a.tournament_id = p_tournament_id AND a.opened_sent_at IS NULL) END,
    'alerted', CASE WHEN v_manage THEN (
       SELECT count(*) FROM public.tournament_entry_alerts a
        WHERE a.tournament_id = p_tournament_id AND a.opened_sent_at IS NOT NULL) END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_entry_open_alert(p_tournament_id uuid, p_on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := public.resolve_my_player_id();
BEGIN
  IF auth.uid() IS NULL OR v_me IS NULL THEN
    RAISE EXCEPTION 'Sign in and set up your profile to get alerts' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_on, false) THEN
    IF public.tournament_entries_window(p_tournament_id) ->> 'state' IS DISTINCT FROM 'not_open' THEN
      RAISE EXCEPTION 'Entries for this tournament aren''t waiting to open' USING ERRCODE = '55000';
    END IF;
    INSERT INTO public.tournament_entry_alerts (tournament_id, player_id)
    VALUES (p_tournament_id, v_me)
    ON CONFLICT (tournament_id, player_id) DO NOTHING;
  ELSE
    DELETE FROM public.tournament_entry_alerts
     WHERE tournament_id = p_tournament_id AND player_id = v_me;
  END IF;
  RETURN public.entry_open_alert_state(p_tournament_id);
END;
$function$;

-- Cron, every 5 minutes.
CREATE OR REPLACE FUNCTION public.notify_entries_open()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  a record;
  v_w jsonb;
  v_closes timestamptz;
  v_closing timestamptz;
  v_title text;
  v_body text;
  v_link text;
  v_sent integer := 0;
BEGIN
  FOR r IN
    SELECT t.id, t.name
      FROM public.tournaments t
     WHERE lower(COALESCE(t.status, '')) IN ('upcoming', 'active')
       AND EXISTS (SELECT 1 FROM public.tournament_entry_alerts ea
                    WHERE ea.tournament_id = t.id AND ea.closing_sent_at IS NULL)
  LOOP
    v_w := public.tournament_entries_window(r.id);
    CONTINUE WHEN v_w ->> 'state' IS DISTINCT FROM 'open';
    v_closes := (v_w ->> 'closes_at')::timestamptz;
    v_link := '/tournaments/' || r.id || '?panel=my-entry';

    -- 1. Entries are open: everyone still waiting, once (already entered: stamped, not sent).
    v_title := 'Entries are open: ' || COALESCE(r.name, 'tournament');
    v_body := CASE WHEN v_closes IS NOT NULL
                   THEN 'Enter in the app before ' || public.entry_alert_time_label(v_closes) || '.'
                   ELSE 'Enter in the app now.' END;
    FOR a IN
      UPDATE public.tournament_entry_alerts
         SET opened_sent_at = now()
       WHERE tournament_id = r.id AND opened_sent_at IS NULL
      RETURNING player_id
    LOOP
      CONTINUE WHEN public.entry_alert_has_entry(r.id, a.player_id);
      PERFORM public.tournament_member_alert(a.player_id, v_title, v_body, v_link);
      v_sent := v_sent + 1;
    END LOOP;

    -- 2. About a day before entries close: those still without an entry, once.
    IF COALESCE((v_w ->> 'closing_soon')::boolean, false) THEN
      v_closing := (v_w ->> 'closing_at')::timestamptz;
      v_title := 'Entries close soon: ' || COALESCE(r.name, 'tournament');
      v_body := 'You haven''t entered yet. Entries close '
        || COALESCE(public.entry_alert_time_label(v_closing), 'soon') || '.';
      FOR a IN
        SELECT ea.player_id
          FROM public.tournament_entry_alerts ea
         WHERE ea.tournament_id = r.id
           AND ea.closing_sent_at IS NULL
           AND ea.opened_sent_at IS NOT NULL
           AND ea.opened_sent_at <= now() - interval '12 hours'
         FOR UPDATE SKIP LOCKED
      LOOP
        CONTINUE WHEN public.entry_alert_has_entry(r.id, a.player_id);
        UPDATE public.tournament_entry_alerts
           SET closing_sent_at = now()
         WHERE tournament_id = r.id AND player_id = a.player_id;
        PERFORM public.tournament_member_alert(a.player_id, v_title, v_body, v_link);
        v_sent := v_sent + 1;
      END LOOP;
    END IF;
  END LOOP;
  RETURN v_sent;
END;
$function$;

-- ---------- grants ----------
REVOKE ALL ON FUNCTION public.tournament_entries_window(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.entry_alert_time_label(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.entry_alert_has_entry(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_entries_open() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.entry_open_alert_state(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_entry_open_alert(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tournament_entries_window(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.entry_alert_time_label(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.entry_alert_has_entry(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.entry_open_alert_state(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_entry_open_alert(uuid, boolean) TO authenticated, service_role;

-- Schedule (pg_cron runs as the owner). Re-created by name so this file can run twice.
DO $cron$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'entries-open-alerts';
  PERFORM cron.schedule('entries-open-alerts', '*/5 * * * *', 'SELECT public.notify_entries_open()');
END
$cron$;

COMMIT;
