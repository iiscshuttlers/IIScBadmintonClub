/**
 * BWF-style rank movement (plan item 10) from `ranking_movement(list)`:
 * current club rank against the ranks from just before the latest rating
 * tournament (migration 20261214120000). The club plays only a few
 * tournaments a year, so a weekly comparison went flat a week after each one.
 * Before that migration, or when no snapshot predates the tournament, the
 * comparison is the latest weekly snapshot at least 6 days old.
 */
import { formatDate } from "@/lib/dates";

export type RankList = "overall" | "singles" | "doubles" | "mixed";

export interface RankMovement {
  rank: number;
  previousRank: number | null;
  /** Positive = moved up. */
  delta: number | null;
  /** none = no comparison snapshot yet; new = first time ranked; re = re-entry. */
  status: "none" | "moved" | "new" | "re";
  since: string | null;
  peakRank: number | null;
  /** The tournament the comparison starts from; null for the weekly fallback. */
  sinceTournament?: string | null;
}

export interface MovementLabel {
  text: string; // "▲3", "▼1", "–", "NEW", "RE"
  /** Full wording for screen readers and tooltips. */
  long: string;
  tone: "up" | "down" | "same" | "new" | "none";
}

function sinceText(since: string | null, tournament?: string | null): string {
  if (tournament) return ` since ${tournament}`;
  if (!since) return "";
  return ` since ${formatDate(since, { year: "never" })}`;
}

export function movementLabel(m: RankMovement | undefined | null): MovementLabel | null {
  if (!m || m.status === "none") return null;
  if (m.status === "new") return { text: "NEW", long: `New in the rankings${sinceText(m.since, m.sinceTournament)}`, tone: "new" };
  if (m.status === "re") return { text: "RE", long: `Back in the rankings${sinceText(m.since, m.sinceTournament)}`, tone: "new" };
  const d = m.delta ?? 0;
  if (d > 0) return { text: `▲${d}`, long: `Up ${d} ${d === 1 ? "place" : "places"}${sinceText(m.since, m.sinceTournament)} (was ${m.previousRank})`, tone: "up" };
  if (d < 0) return { text: `▼${-d}`, long: `Down ${-d} ${d === -1 ? "place" : "places"}${sinceText(m.since, m.sinceTournament)} (was ${m.previousRank})`, tone: "down" };
  return { text: "–", long: `No change${sinceText(m.since, m.sinceTournament)}`, tone: "same" };
}

export function toMovementMap(
  rows: Array<{
    player_id: string; rank: number; previous_rank: number | null; delta: number | null; status: string;
    since: string | null; peak_rank: number | null; since_tournament?: string | null;
  }>,
): Record<string, RankMovement> {
  const out: Record<string, RankMovement> = {};
  for (const r of rows) {
    const status = (["none", "moved", "new", "re"] as const).includes(r.status as RankMovement["status"]) ? (r.status as RankMovement["status"]) : "none";
    out[r.player_id] = {
      rank: r.rank,
      previousRank: r.previous_rank,
      delta: r.delta,
      status,
      since: r.since,
      peakRank: r.peak_rank,
      sinceTournament: r.since_tournament ?? null,
    };
  }
  return out;
}
