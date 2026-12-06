-- Rollback for 20261206120000_notification_access.sql (restores the old, looser rules).
-- Then: npx supabase migration repair --status reverted 20261206120000 --remote --yes
BEGIN;
DROP POLICY IF EXISTS "Users can view their own notifications" ON public.notifications;
CREATE POLICY "Users can view their own notifications" ON public.notifications FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own notifications" ON public.notifications;
CREATE POLICY "Users can update their own notifications" ON public.notifications FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own notifications" ON public.notifications;
CREATE POLICY "Users can delete their own notifications" ON public.notifications FOR DELETE USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Signed-in users can insert notifications" ON public.notifications;
CREATE POLICY "Service role and functions can insert notifications" ON public.notifications FOR INSERT WITH CHECK (true);
GRANT INSERT, UPDATE, DELETE ON public.notifications TO anon;
COMMIT;
