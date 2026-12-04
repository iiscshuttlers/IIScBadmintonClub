import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export interface TournamentRun {
  tournament_id: string;
  tournament_name: string;
  category: string;
  wins: number;
  losses: number;
  deepest_round_name: string;
  eliminated: boolean; // true = lost their latest match; false = still in or won it all
}

/** A run while it is being built; `_round` tracks the deepest round seen. */
type RunInProgress = TournamentRun & { _round: number };

export interface RunMatchRow {
  tournament_id: string;
  category: string;
  round: number;
  round_name: string | null;
  winner_side: number | null;
  player1_id: string | null;
  player2_id: string | null;
  player3_id: string | null;
  player4_id: string | null;
  tournaments?: { name: string | null } | null;
}

/**
 * One run per tournament + category. A player is out only when they lost
 * their latest match: in a repechage draw a Round 1 loss isn't the end, so
 * an earlier loss must not mark the run as eliminated.
 */
export function buildTournamentRuns(rows: RunMatchRow[], playerId: string): TournamentRun[] {
  const map = new Map<string, RunInProgress>();
  const sorted = [...rows].sort((a, b) => (a.round ?? 0) - (b.round ?? 0));
  for (const m of sorted) {
    const key = `${m.tournament_id}__${m.category}`;
    const isTeam1 = m.player1_id === playerId || m.player3_id === playerId;
    const playerWon = (isTeam1 && m.winner_side === 1) || (!isTeam1 && m.winner_side === 2);
    const roundName = m.round_name ?? `Round ${m.round}`;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        tournament_id: m.tournament_id,
        tournament_name: m.tournaments?.name ?? "Tournament",
        category: m.category,
        wins: playerWon ? 1 : 0,
        losses: playerWon ? 0 : 1,
        deepest_round_name: roundName,
        eliminated: !playerWon,
        _round: m.round ?? 0,
      });
      continue;
    }
    if (playerWon) existing.wins++;
    else existing.losses++;
    if ((m.round ?? 0) >= existing._round) {
      existing._round = m.round ?? 0;
      existing.deepest_round_name = roundName;
      existing.eliminated = !playerWon; // the latest result decides
    }
  }
  return Array.from(map.values()).map(({ _round, ...run }) => run);
}

export function useTournamentMatchHistory(playerId: string | undefined) {
  return useQuery<TournamentRun[]>({
    queryKey: ["tournamentMatchHistory", playerId],
    enabled: !!playerId,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      if (!playerId) return [];

      const { data, error } = await supabase
        .from("tournament_matches")
        .select("tournament_id, category, round, round_name, winner_side, player1_id, player2_id, player3_id, player4_id, status, tournaments(name)")
        .in("status", ["completed", "walkover"])
        .or(
          `player1_id.eq.${playerId},player2_id.eq.${playerId},player3_id.eq.${playerId},player4_id.eq.${playerId}`
        )
        .order("round", { ascending: true });

      if (error) throw error;
      if (!data) return [];

      return buildTournamentRuns(data as unknown as RunMatchRow[], playerId);
    },
  });
}
