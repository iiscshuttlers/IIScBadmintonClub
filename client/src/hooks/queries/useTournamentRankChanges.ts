import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { RankList } from "@/lib/rankMovement";
import type { RankChangeRow } from "@/lib/rankChanges";

/** Every player's rank before/after each rating tournament for one list (plain rows; the cache is persisted). */
export function useTournamentRankChanges(list: RankList = "overall", enabled = true) {
  return useQuery<RankChangeRow[]>({
    queryKey: ["tournament-rank-changes", list],
    enabled,
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("tournament_rank_changes", { p_list: list });
      // Migration not applied yet → nothing to show rather than an error.
      if (error) return [];
      return (data ?? []) as RankChangeRow[];
    },
  });
}
