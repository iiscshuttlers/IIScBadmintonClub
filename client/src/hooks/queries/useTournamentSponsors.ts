import { useQuery } from "@tanstack/react-query";
import { isUuid } from "@/lib/tournamentRoutes";
import { fetchTournamentSponsors } from "@/services/tournament/sponsors";
import type { Sponsor } from "@/lib/sponsors";

export const sponsorsKey = (tournamentId: string) => ["tournament_sponsors", tournamentId] as const;

const NONE: Sponsor[] = [];

/**
 * A tournament's sponsors, in display order. Empty (never an error state)
 * when there are none, the migration isn't applied, or the read fails: a
 * sponsor strip is never worth an error message.
 */
export function useTournamentSponsors(tournamentId: string | null | undefined): Sponsor[] {
  const id = tournamentId ?? "";
  const q = useQuery({
    queryKey: sponsorsKey(id),
    queryFn: () => fetchTournamentSponsors(id),
    enabled: isUuid(id),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return Array.isArray(q.data?.sponsors) ? q.data.sponsors : NONE;
}
