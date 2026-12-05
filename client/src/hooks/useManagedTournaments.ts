import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";

/**
 * Tournaments the signed-in user may manage in the Tournament Manager: every
 * tournament for site admins; otherwise the ones they created or are an
 * Organizer of. Mirrors the server's is_tournament_manager(), which is what
 * actually allows the writes.
 */
export function useManagedTournaments() {
  const { session, profile, isAdmin, isInitializing } = useAuth();
  const authId = session?.user?.id ?? null;
  const playerId = profile?.id ?? null;

  const { data: ids = [], isLoading } = useQuery<string[]>({
    queryKey: ["managed-tournament-ids", authId, playerId],
    enabled: !!authId && !isAdmin && !isInitializing,
    staleTime: 30_000,
    queryFn: async () => {
      const people = [...new Set([authId, playerId].filter(Boolean))] as string[];
      const [created, organising] = await Promise.all([
        supabase.from("tournaments").select("id").in("created_by", people),
        supabase.from("tournament_officials").select("tournament_id").eq("role", "ORGANIZER").in("user_id", people),
      ]);
      // Plain array: the react-query cache is persisted, a Set would not survive.
      return [...new Set([
        ...(created.data ?? []).map((r) => r.id as string),
        ...(organising.data ?? []).map((r) => r.tournament_id as string),
      ])];
    },
  });

  return {
    isAdmin,
    /** null = all tournaments (admin). */
    managedIds: isAdmin ? null : ids,
    isLoading: isInitializing || (!isAdmin && !!authId && isLoading),
    canManage: (tournamentId: string | null | undefined) => !!tournamentId && (isAdmin || ids.includes(tournamentId)),
  };
}
