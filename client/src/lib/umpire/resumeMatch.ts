import type { BwfMatchState } from "@/types/umpire";
import {
  getLiveMatchesFromSiteData,
  fetchMatchScoreAndSets,
  fetchStoredPointLog,
} from "@/services/matchService";
import { recoverMatchFromTournamentRow, splitSets, type TournamentRowForRecovery } from "./resumeRecovery";

/** A tournament match row as the umpire lists carry it. */
export type ResumableRow = TournamentRowForRecovery & {
  status: string;
  team1_label: string | null;
  team2_label: string | null;
};

type Side = BwfMatchState["t1"];

function splitTeam(label: string | null | undefined): string[] {
  return (label ?? "").split(/[&,]/).map((s) => s.trim()).filter(Boolean);
}

function applySide(side: Side, label: string | null | undefined, p1Id: string | null | undefined, p2Id: string | null | undefined): Side {
  const names = splitTeam(label);
  if (!names.length) return side; // nothing usable in the bracket: keep the snapshot
  return {
    ...side,
    p1Name: names[0] ?? side?.p1Name,
    // Only fill p2 for a genuine doubles pairing; never invent one.
    ...(names.length > 1 ? { p2Name: names[1] } : {}),
    ...(p1Id ? { p1Id } : {}),
    ...(p2Id ? { p2Id } : {}),
    teamName: label ?? side?.teamName,
  };
}

/**
 * Overlay the bracket's current team labels onto a resumed live-match
 * snapshot. Only names and the player ids behind them are touched: scores,
 * games, serve state, point log and status come from the snapshot untouched,
 * so resuming can never change the state of a match in play.
 */
export function withFreshTeamNames(liveState: BwfMatchState, row: ResumableRow): BwfMatchState {
  if (!liveState || !row) return liveState;
  return {
    ...liveState,
    t1: applySide(liveState.t1, row.team1_label, row.player1_id, row.player3_id),
    t2: applySide(liveState.t2, row.team2_label, row.player2_id, row.player4_id),
  };
}

export interface ResumeResult {
  /** The state to open the scoring screen with, or null to start the match fresh. */
  state: BwfMatchState | null;
  /** Where the state came from, for the umpire's toast. */
  source: "live" | "recovered" | "fresh";
  /** Shown to the umpire when the state had to be rebuilt from the match row. */
  notice?: string;
}

/**
 * What to open an in-progress tournament match with.
 *
 * 1. The live snapshot (site_data.live_matches), with fresh team names.
 * 2. Otherwise the score and completed games still on the match row, plus the
 *    server copy of the point log when it agrees with them.
 * 3. Otherwise nothing: the match starts from its setup screen.
 *
 * Both umpire screens used to differ here: /officiate restarted every resumed
 * match at 0-0 and overwrote the live snapshot.
 */
export async function loadResumeState(
  row: ResumableRow,
  umpire: { id: string; name: string },
): Promise<ResumeResult> {
  if (row.status !== "in_progress") return { state: null, source: "fresh" };

  const live = await getLiveMatchesFromSiteData().catch(() => ({} as Record<string, unknown>));
  const liveState = live?.[row.id] as BwfMatchState | undefined;
  if (liveState && liveState.t1 && liveState.t2) {
    return { state: withFreshTeamNames(liveState, row), source: "live" };
  }

  const scores = (await fetchMatchScoreAndSets(row.id).catch(() => null)) ?? { score: null, sets_history: null };
  const { completed, current } = splitSets(scores);
  if (completed.length === 0 && current[0] === 0 && current[1] === 0) {
    return { state: null, source: "fresh" };
  }

  const storedLog = await fetchStoredPointLog(row.id).catch(() => null);
  const recovered = recoverMatchFromTournamentRow(
    row,
    scores,
    umpire,
    (storedLog as { points?: unknown } | null)?.points,
  );
  const scoreLine = `${completed.length > 0 ? completed.join(", ") + " | " : ""}${current[0]}-${current[1]}`;
  return {
    state: recovered,
    source: "recovered",
    notice:
      `Recovered ${scoreLine}. ` +
      (recovered.pointLog.length > 0
        ? "The point log and serving side were restored: check which player is serving before continuing."
        : "The point log and serve order could not be restored: check who is serving before continuing."),
  };
}
