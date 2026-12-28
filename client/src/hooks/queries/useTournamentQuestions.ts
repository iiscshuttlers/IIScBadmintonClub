import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { fetchTournamentQuestions } from "@/services/tournament/tournamentInfo";

/** Every key here starts with this, so one invalidation refreshes them all. */
export const TOURNAMENT_QUESTIONS_KEY = "tournament-questions";

/**
 * Questions for one tournament as the viewer may see them (pinned Q&A for
 * everyone, own questions, everything for managers). Keyed by login so a
 * sign-in or sign-out never shows another viewer's list.
 */
export function useTournamentQuestions(tournamentId: string | null | undefined, enabled = true) {
  const { session } = useAuth();
  return useQuery({
    queryKey: [TOURNAMENT_QUESTIONS_KEY, tournamentId ?? "", session?.user?.id ?? null],
    enabled: !!tournamentId && enabled,
    queryFn: () => fetchTournamentQuestions(tournamentId!),
    staleTime: 30_000,
    refetchInterval: session ? 120_000 : false,
    // A manager's view carries askers' names: not kept in the session cache.
    meta: { persist: false },
    retry: 1,
  });
}

export function useRefreshTournamentQuestions() {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: [TOURNAMENT_QUESTIONS_KEY] });
  }, [qc]);
}
