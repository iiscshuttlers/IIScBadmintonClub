-- verify_tournament_readiness is SECURITY DEFINER with no caller check, and
-- production still granted anon EXECUTE (20261113123000 revoked it; the grant
-- drifted back). Signed-out visitors could read any tournament's readiness,
-- drafts included. The only caller is the admin Settings tab, signed in.
-- transition_tournament_lifecycle was already authenticated-only.

REVOKE ALL ON FUNCTION public.verify_tournament_readiness(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_tournament_readiness(uuid, text) TO authenticated, service_role;
