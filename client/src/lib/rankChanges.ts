/**
 * Rank before and after each rating tournament, from the
 * `tournament_rank_changes(list)` RPC (migration 20261214120000). The club
 * plays 3-5 tournaments a year, so rankings are told per tournament: the
 * results post names the biggest climbers and the profile shows the rank
 * after each tournament.
 */

export interface RankChangeRow {
  tournament_id: string;
  tournament_name: string;
  start_date: string | null;
  end_date: string | null;
  player_id: string;
  rank_before: number | null;
  rank_after: number | null;
}

export interface Climber {
  playerId: string;
  /** Places gained (always > 0). */
  up: number;
  /** Rank after the tournament. */
  rank: number;
}

export interface RankHistoryEntry {
  tournamentId: string;
  tournamentName: string;
  /** Last day of the tournament (YYYY-MM-DD). */
  date: string;
  rank: number | null;
  /** Places gained across the tournament; null when unranked before or after. */
  change: number | null;
}

/** Biggest risers across one tournament: most places gained, then best rank. */
export function climbersFor(rows: readonly RankChangeRow[], tournamentId: string, limit = 3): Climber[] {
  return rows
    .filter((r) => r.tournament_id === tournamentId && r.rank_before != null && r.rank_after != null && r.rank_before > r.rank_after)
    .map((r) => ({ playerId: r.player_id, up: r.rank_before! - r.rank_after!, rank: r.rank_after! }))
    .sort((a, b) => b.up - a.up || a.rank - b.rank)
    .slice(0, limit);
}

/** One player's rank after each tournament, oldest first. Unranked-after rows are kept only if ranked before. */
export function rankHistoryFor(rows: readonly RankChangeRow[], playerId: string): RankHistoryEntry[] {
  return rows
    .filter((r) => r.player_id === playerId && (r.rank_after != null || r.rank_before != null))
    .map((r) => ({
      tournamentId: r.tournament_id,
      tournamentName: r.tournament_name,
      date: (r.end_date ?? r.start_date ?? "").slice(0, 10),
      rank: r.rank_after,
      change: r.rank_before != null && r.rank_after != null ? r.rank_before - r.rank_after : null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
