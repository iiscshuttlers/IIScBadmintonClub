import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NO_CHEERS, type MatchCheerCounts } from "@/lib/cheers";
import { isUuid } from "@/lib/tournamentRoutes";
import {
  fetchMatchCheers,
  fetchTournamentCheers,
  subscribeToCheers,
  type MatchCheersResult,
  type TournamentCheerRow,
} from "@/services/tournament/cheers";

export const matchCheersKey = (matchId: string) => ["match_cheers", matchId] as const;
export const tournamentCheersKey = (tournamentId: string) => ["tournament_cheers", tournamentId] as const;

/**
 * One match's cheer counts, kept live through Realtime while `live` is true
 * (plus a slow refetch in case the socket drops). `available` is false until
 * the cheers migration is applied: hide the feature then.
 */
export function useMatchCheers(matchId: string | null | undefined, live: boolean) {
  const qc = useQueryClient();
  const id = matchId ?? "";
  const q = useQuery({
    queryKey: matchCheersKey(id),
    queryFn: () => fetchMatchCheers(id),
    enabled: isUuid(id),
    staleTime: 10_000,
    refetchInterval: live ? 30_000 : false,
    retry: 1,
  });
  const available = q.data?.available === true;

  useEffect(() => {
    if (!live || !available || !isUuid(id)) return;
    return subscribeToCheers({ matchId: id }, (row) => {
      qc.setQueryData<MatchCheersResult>(matchCheersKey(id), { available: true, counts: row.counts });
    });
  }, [id, live, available, qc]);

  return { available, counts: q.data?.counts ?? NO_CHEERS, loaded: q.isSuccess };
}

/**
 * Cheer counts for every match of a tournament (venue screen), keyed by match
 * id in memory (the cached data stays a plain array).
 */
export function useTournamentCheers(tournamentId: string | null | undefined, enabled = true) {
  const qc = useQueryClient();
  const id = tournamentId ?? "";
  const q = useQuery({
    queryKey: tournamentCheersKey(id),
    queryFn: () => fetchTournamentCheers(id),
    enabled: enabled && isUuid(id),
    staleTime: 10_000,
    refetchInterval: enabled ? 60_000 : false,
    retry: 1,
  });
  // A cached answer doesn't count while switched off (cheers turned off, nothing live).
  const available = enabled && q.data?.available === true;

  useEffect(() => {
    if (!available || !isUuid(id)) return;
    return subscribeToCheers({ tournamentId: id }, (row) => {
      qc.setQueryData<{ available: boolean; rows: TournamentCheerRow[] }>(tournamentCheersKey(id), (prev) => {
        const rows = Array.isArray(prev?.rows) ? prev.rows.filter((r) => r.match_id !== row.match_id) : [];
        return { available: true, rows: [...rows, row] };
      });
    });
  }, [id, available, qc]);

  const byMatch = useMemo(() => {
    const out: Record<string, MatchCheerCounts> = {};
    for (const r of Array.isArray(q.data?.rows) ? q.data.rows : []) out[r.match_id] = r.counts;
    return out;
  }, [q.data]);

  return { available, byMatch };
}
