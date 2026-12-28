import { useQuery } from "@tanstack/react-query";
import { isUuid } from "@/lib/tournamentRoutes";
import { fetchCheersEnabled } from "@/services/tournament/cheers";

/**
 * The organisers' cheers switch for screens that don't load the tournament
 * row (TV scoreboard). True unless the organisers turned cheers off; while
 * loading, or before the migration, true as well (the counts then hide
 * themselves).
 */
export function useCheersEnabled(tournamentId: string | null | undefined): boolean {
  const id = tournamentId ?? "";
  const q = useQuery({
    queryKey: ["tournament_cheers_enabled", id],
    queryFn: () => fetchCheersEnabled(id),
    enabled: isUuid(id),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: 1,
  });
  return q.data !== false;
}
