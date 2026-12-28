-- Rollback of 20261222130000_waitlist_replacement.sql.
-- Slots already filled stay filled (the participant rows and draw rows keep the
-- incoming pair). Requests closed as 'replaced' become 'removed', the nearest
-- old status; who replaced them stays in tournament_entry_events ('promoted'
-- with into_draw). The replacement column goes.
-- Then: npx supabase migration repair --status reverted 20261222130000 --remote --yes
BEGIN;

DROP FUNCTION IF EXISTS public.fill_withdrawn_slot(uuid, uuid);
DROP FUNCTION IF EXISTS public.withdrawn_slot_options(uuid);
DROP FUNCTION IF EXISTS public.withdrawn_slot_block_reason(uuid, text, uuid[]);

UPDATE public.tournament_withdrawal_requests SET status = 'removed' WHERE status = 'replaced';

ALTER TABLE public.tournament_withdrawal_requests
  DROP CONSTRAINT IF EXISTS tournament_withdrawal_requests_status_check;
ALTER TABLE public.tournament_withdrawal_requests
  ADD CONSTRAINT tournament_withdrawal_requests_status_check
  CHECK (status IN ('pending', 'waiting_opponent', 'removed', 'walkover', 'dismissed'));

ALTER TABLE public.tournament_withdrawal_requests DROP COLUMN IF EXISTS replacement;

COMMIT;
