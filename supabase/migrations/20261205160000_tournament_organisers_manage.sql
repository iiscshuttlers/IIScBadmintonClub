-- Tournament organisers (tournament_officials.role = 'ORGANIZER') co-manage
-- their tournament: entries, draws, settings and round rules, the same as the
-- tournament's creator. Before this, is_tournament_manager() only knew site
-- admins and the creator, so the Organizer role granted almost nothing, and
-- match rows (draw generation) were writable only by admins and club umpires.
--
-- Scope stays per tournament: no club-wide powers. Organisers cannot hand the
-- tournament to someone else (created_by is guarded) or delete it.

BEGIN;

CREATE OR REPLACE FUNCTION public.is_tournament_manager(t_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.is_admin_or_master()
      OR EXISTS (
           SELECT 1 FROM public.tournaments t
            WHERE t.id = t_id
              AND (t.created_by = auth.uid() OR public.is_my_player_id(t.created_by)))
      OR EXISTS (
           SELECT 1 FROM public.tournament_officials o
            WHERE o.tournament_id = t_id
              AND o.role = 'ORGANIZER'
              AND (o.user_id = auth.uid() OR public.is_my_player_id(o.user_id)));
$function$;

-- Grants unchanged on purpose: public read policies (team members, lineups)
-- call this for signed-out visitors too, so anon must keep EXECUTE.

-- Settings (name, dates, visibility, draw formats, scoring defaults).
DROP POLICY IF EXISTS tournaments_manager_update ON public.tournaments;
CREATE POLICY tournaments_manager_update ON public.tournaments
  FOR UPDATE TO authenticated
  USING (public.is_tournament_manager(id))
  WITH CHECK (public.is_tournament_manager(id));

-- Only a site admin may change who owns a tournament.
CREATE OR REPLACE FUNCTION public.guard_tournament_owner_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by AND NOT public.is_admin_or_master() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'owner_change_forbidden: Only a site admin can change who owns a tournament.';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS tournaments_guard_owner_change ON public.tournaments;
CREATE TRIGGER tournaments_guard_owner_change
  BEFORE UPDATE OF created_by ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION public.guard_tournament_owner_change();

-- Entries.
DROP POLICY IF EXISTS tp_manager_all ON public.tournament_participants;
CREATE POLICY tp_manager_all ON public.tournament_participants
  FOR ALL TO authenticated
  USING (public.is_tournament_manager(tournament_id))
  WITH CHECK (public.is_tournament_manager(tournament_id));

-- Draws: generating, regenerating and editing match rows. Result rewrites stay
-- behind guard_tournament_match_direct_edit, as for admins.
DROP POLICY IF EXISTS tm_manager_write ON public.tournament_matches;
CREATE POLICY tm_manager_write ON public.tournament_matches
  FOR ALL TO authenticated
  USING (public.is_tournament_manager(tournament_id))
  WITH CHECK (public.is_tournament_manager(tournament_id));

-- Per-round scoring rules.
DROP POLICY IF EXISTS trr_manager_all ON public.tournament_round_rules;
CREATE POLICY trr_manager_all ON public.tournament_round_rules
  FOR ALL TO authenticated
  USING (public.is_tournament_manager(tournament_id))
  WITH CHECK (public.is_tournament_manager(tournament_id));

COMMIT;
