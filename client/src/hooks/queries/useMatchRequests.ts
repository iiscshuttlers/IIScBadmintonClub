import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import {
  fetchMatchReschedule,
  fetchMatchScoreReports,
  fetchOpenReschedules,
  fetchOpenScoreReports,
} from "@/services/tournament/matchRequests";

/** Every key here starts with this, so one invalidation refreshes them all. */
export const MATCH_REQUESTS_KEY = "match-requests";

/** Reschedule requests of one match (its players and the officials only). */
export function useMatchReschedule(matchId: string, enabled = true) {
  const { session } = useAuth();
  return useQuery({
    queryKey: [MATCH_REQUESTS_KEY, "reschedule", matchId, session?.user?.id ?? null],
    enabled: !!session && !!matchId && enabled,
    queryFn: () => fetchMatchReschedule(matchId),
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: 1,
  });
}

/** Score reports of one match: your own, or every open one for officials. */
export function useMatchScoreReports(matchId: string, enabled = true) {
  const { session } = useAuth();
  return useQuery({
    queryKey: [MATCH_REQUESTS_KEY, "score-reports", matchId, session?.user?.id ?? null],
    enabled: !!session && !!matchId && enabled,
    queryFn: () => fetchMatchScoreReports(matchId),
    staleTime: 30_000,
    retry: 1,
  });
}

/** Open reschedule requests and score reports of a tournament, for its officials. */
export function useOpenMatchRequests(tournamentId: string | null | undefined, enabled = true) {
  const { session } = useAuth();
  return useQuery({
    queryKey: [MATCH_REQUESTS_KEY, "open", tournamentId ?? "", session?.user?.id ?? null],
    enabled: !!session && !!tournamentId && enabled,
    queryFn: async () => {
      const [reschedules, reports] = await Promise.all([
        fetchOpenReschedules(tournamentId!),
        fetchOpenScoreReports(tournamentId!),
      ]);
      // Plain objects only: the query cache is persisted.
      return {
        available: reschedules.available || reports.available,
        reschedules: reschedules.requests,
        reports: reports.reports,
      };
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
}

/** Refresh request lists (and match rows, which an approval moves). */
export function useRefreshMatchRequests() {
  const qc = useQueryClient();
  return useCallback(
    (alsoMatches = false) => {
      void qc.invalidateQueries({ queryKey: [MATCH_REQUESTS_KEY] });
      if (alsoMatches) void qc.invalidateQueries({ queryKey: ["tournament_matches"] });
    },
    [qc],
  );
}
