import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Ids of the tournaments the signed-in user created or officiates (any
 * ORGANIZER / UMPIRE / REFEREE row), from my_official_tournament_ids().
 * Officials who were only added to a tournament have no club umpire role,
 * so this is what lets them into the umpire screen.
 */
export function useMyOfficialTournamentIds() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  return useQuery({
    queryKey: ["my_official_tournament_ids", userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.rpc("my_official_tournament_ids");
      if (error) throw error;
      // A plain array: the query cache is persisted (no Set/Map).
      return Array.isArray(data) ? (data as string[]) : [];
    },
  });
}
