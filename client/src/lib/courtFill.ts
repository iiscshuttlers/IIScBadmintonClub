/**
 * "Fill courts": draft a court and a start time for every ready match that has
 * none, earliest round first, so organisers don't schedule a draw by hand.
 *
 * Greedy and deterministic: each match takes the court that frees up first,
 * no earlier than the moment all its players have rested since their last
 * match. Only drafts are produced; the organiser reviews and saves them, and
 * the usual conflict checks still run on the drafts.
 */
import { byeWalkoverSide, matchReadiness } from "./slotLabel";

export interface FillMatch {
  id: string;
  category: string;
  round: number;
  match_number: number;
  status: string;
  team1_label: string | null;
  team2_label: string | null;
  player1_id?: string | null;
  player2_id?: string | null;
  player3_id?: string | null;
  player4_id?: string | null;
  court_number: string | null;
  scheduled_at: string | null;
  ended_at?: string | null;
  is_tie?: boolean;
}

export interface FillOptions {
  courts: string[];
  /** Earliest start for any drafted match. */
  start: Date;
  estimatedMinutes: number;
  minRestMinutes: number;
}

export interface FillDraft {
  matchId: string;
  court: string;
  start: Date;
}

const MIN = 60_000;

/** Who plays: account ids where known, else the names on the label ("A & B", "A / B"). */
export function competitorKeys(m: FillMatch, side: 1 | 2): string[] {
  const ids = (side === 1 ? [m.player1_id, m.player3_id] : [m.player2_id, m.player4_id]).filter(Boolean) as string[];
  if (ids.length) return ids.map((id) => `id:${id}`);
  const label = side === 1 ? m.team1_label : m.team2_label;
  return (label ?? "")
    .split(/\s*(?:&|\/|\+|,| and )\s*/i)
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean)
    .map((n) => `name:${n}`);
}

/** Ready to schedule: both sides hold an entry, no court or time yet, not a bye walkover. */
export function isFillable(m: FillMatch): boolean {
  return (
    !m.is_tie &&
    m.status === "scheduled" &&
    !m.court_number &&
    !m.scheduled_at &&
    matchReadiness(m).ready &&
    byeWalkoverSide(m) == null
  );
}

export function planCourtFill(matches: FillMatch[], opts: FillOptions): FillDraft[] {
  const courts = [...new Set(opts.courts.map((c) => c.trim()).filter(Boolean))];
  if (!courts.length) return [];
  const est = Math.max(5, opts.estimatedMinutes) * MIN;
  const rest = Math.max(0, opts.minRestMinutes) * MIN;
  const startAt = opts.start.getTime();

  // When each court is next free, from matches already placed on it.
  const courtFree = new Map(courts.map((c) => [c, startAt]));
  // When each player is next allowed on court (last finish + rest).
  const playerFree = new Map<string, number>();

  for (const m of matches) {
    if (m.is_tie || m.status === "cancelled") continue;
    const begun = m.scheduled_at ? new Date(m.scheduled_at).getTime() : null;
    const finished = m.ended_at ? new Date(m.ended_at).getTime() : begun != null ? begun + est : null;
    if (finished == null) continue;
    const court = m.court_number?.trim();
    if (court && courtFree.has(court) && !["completed", "walkover"].includes(m.status)) {
      courtFree.set(court, Math.max(courtFree.get(court)!, finished));
    }
    for (const k of [...competitorKeys(m, 1), ...competitorKeys(m, 2)]) {
      playerFree.set(k, Math.max(playerFree.get(k) ?? 0, finished + rest));
    }
  }

  const queue = matches
    .filter(isFillable)
    .sort((a, b) => a.round - b.round || a.match_number - b.match_number || a.category.localeCompare(b.category));

  const drafts: FillDraft[] = [];
  for (const m of queue) {
    const keys = [...competitorKeys(m, 1), ...competitorKeys(m, 2)];
    const ready = Math.max(startAt, ...keys.map((k) => playerFree.get(k) ?? 0));
    let best: { court: string; at: number } | null = null;
    for (const c of courts) {
      const at = Math.max(courtFree.get(c)!, ready);
      if (!best || at < best.at) best = { court: c, at };
    }
    if (!best) continue;
    drafts.push({ matchId: m.id, court: best.court, start: new Date(best.at) });
    courtFree.set(best.court, best.at + est);
    for (const k of keys) playerFree.set(k, best.at + est + rest);
  }
  return drafts;
}
