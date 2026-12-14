-- Migration: 20261214150000_reapply_contact_column_restrictions.sql
-- Kept in supabase/pending/ (not migrations/) so `db push` can never apply it
-- early; move it into migrations/ with a fresh timestamp when the steps below are done.
--
-- Re-applies the contact-detail restrictions of 20261113180000 (players) and
-- 20261114090000 (tournament_participants.email, find_lost_posts.claim_contact).
-- Both were undone by hand on 14/15 Nov (GRANT SELECT … TO anon, authenticated)
-- because installs from 19 Oct still ran `select("*")` on those tables and
-- broke. The checked RPCs those migrations added were never dropped, so only
-- the column-level grants are restored here; nothing else is redefined.
--
-- APPLY ONLY AFTER:
--   1. a client release with the minimum-version gate (lib/appVersion
--      minVersionCode) is live on Play and the website;
--   2. data/app-version.json has "minVersionCode" set to that release, so
--      older installs are blocked with "Update required" instead of breaking;
--   3. supabase/tests/tournament_visibility_assertions.sql passes on a
--      rolled-back rehearsal of this file.
-- The preflight below stops the migration if anything running with caller
-- rights still reads a private column.
--
-- Rollback (restores the 14 Nov state):
--   GRANT SELECT ON public.players, public.tournament_participants, public.find_lost_posts TO anon, authenticated;

-- ── 2. Preflight: nothing running with caller rights may read the columns ──

DO $$
DECLARE
  v_bad TEXT;
  v_rx TEXT := '\m(email|iisc_email|contact_number|sr_number)\M';
BEGIN
  SELECT string_agg(format('policy %s on %s.%s', policyname, schemaname, tablename), '; ')
  INTO v_bad
  FROM pg_policies
  WHERE schemaname = 'public'
    AND (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~* v_rx
    AND (tablename = 'players' OR (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~* '\mplayers\M');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Caller-rights policies read private player columns; rewrite them with a SECURITY DEFINER helper first: ' || v_bad;
  END IF;

  SELECT string_agg(p.proname, ', ')
  INTO v_bad
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
  WHERE NOT p.prosecdef
    AND p.prokind IN ('f', 'p')
    AND p.prosrc ~* '\mplayers\M'
    AND p.prosrc ~* v_rx
    AND p.proname NOT IN ('_player_private_columns');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Caller-rights functions read private player columns; make them SECURITY DEFINER or use the contact RPCs first: ' || v_bad;
  END IF;

  SELECT string_agg(c.relname, ', ')
  INTO v_bad
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  WHERE c.relkind = 'v'
    AND coalesce(c.reloptions::text, '') ~* 'security_invoker=(true|on)'
    AND pg_get_viewdef(c.oid) ~* '\mplayers\M'
    AND pg_get_viewdef(c.oid) ~* v_rx;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Security-invoker views read private player columns: ' || v_bad;
  END IF;
END $$;

-- ── 3. Column-level SELECT (players, entries, lost & found) ─────────────────

DO $$
DECLARE
  v_cols TEXT;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'players'
    AND column_name <> ALL (public._player_private_columns());
  REVOKE SELECT ON public.players FROM anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.players TO anon, authenticated', v_cols);

  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'tournament_participants' AND column_name <> 'email';
  REVOKE SELECT ON public.tournament_participants FROM anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.tournament_participants TO anon, authenticated', v_cols);

  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'find_lost_posts' AND column_name <> 'claim_contact';
  REVOKE SELECT ON public.find_lost_posts FROM anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.find_lost_posts TO anon, authenticated', v_cols);
END $$;
