-- In-app notifications: the right people read them, strangers can't write them.
--
-- 1. Read/mark/delete. Alerts are stored under the recipient's players.id
--    (dispatch_authoritative_match_alert, batch-notifications, the app). For
--    members whose player id differs from their login id (3 on 6 Dec 2026)
--    the policies compared only auth.uid(), so their bell list stayed empty.
--    They now also match through is_my_player_id(), as check-ins do.
-- 2. Insert. The policy allowed role "public" with CHECK (true), and anon held
--    INSERT, so a signed-out visitor could put a notification in anyone's bell
--    list. Inserts now need a signed-in user; the app's own inserts (umpire
--    calls, follow notices, admin reminders) all run signed in, and SECURITY
--    DEFINER functions and the service role are unaffected.
--
-- Rollback: supabase/rollbacks/20261206120000_notification_access.rollback.sql

BEGIN;

DROP POLICY IF EXISTS "Users can view their own notifications" ON public.notifications;
CREATE POLICY "Users can view their own notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_my_player_id(user_id));

DROP POLICY IF EXISTS "Users can update their own notifications" ON public.notifications;
CREATE POLICY "Users can update their own notifications" ON public.notifications
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_my_player_id(user_id))
  WITH CHECK ((SELECT auth.uid()) = user_id OR public.is_my_player_id(user_id));

DROP POLICY IF EXISTS "Users can delete their own notifications" ON public.notifications;
CREATE POLICY "Users can delete their own notifications" ON public.notifications
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_my_player_id(user_id));

DROP POLICY IF EXISTS "Service role and functions can insert notifications" ON public.notifications;
CREATE POLICY "Signed-in users can insert notifications" ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL);

REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM anon;

COMMIT;
