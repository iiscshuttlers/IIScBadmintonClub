import { useQuery } from "@tanstack/react-query";
import { fetchTournaments } from "@/services/tournamentService";
import { istDayKey, todayIST } from "@/lib/dates";
import type { Tournament } from "@/types/tournament";

/**
 * A tournament still marked live (status 'active') after its last day (IST)
 * has passed. Organisers forget to close events, which keeps them out of
 * Results; Admin Home and the tournament's Setup nudge them to finish it.
 */
export function endedButStillLive(
  t: Pick<Tournament, "status" | "end_date">,
  today: string = todayIST(),
): boolean {
  if (t.status !== "active" || !t.end_date) return false;
  const lastDay = istDayKey(t.end_date);
  return !!lastDay && lastDay < today;
}

export const ENDED_LIVE_TOURNAMENTS_KEY = ["admin", "ended-live-tournaments"] as const;

/** Live tournaments whose end date has passed, oldest end first. Plain array (the query cache is persisted). */
export function useEndedLiveTournaments(enabled: boolean) {
  return useQuery({
    queryKey: ENDED_LIVE_TOURNAMENTS_KEY,
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<Tournament[]> => {
      const live = await fetchTournaments({ status: ["active"] });
      const today = todayIST();
      return live
        .filter((t) => endedButStillLive(t, today))
        .sort((a, b) => (istDayKey(a.end_date) ?? "").localeCompare(istDayKey(b.end_date) ?? ""));
    },
  });
}
