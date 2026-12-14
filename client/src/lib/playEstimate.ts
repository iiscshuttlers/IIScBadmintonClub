import { buildCourtQueues, type MatchView } from "@/lib/matchView";
import { istDayKey } from "@/lib/dates";

/**
 * "About when do I play?" — a start-time estimate for a match waiting on a
 * court, from the court's queue and how long today's matches have taken.
 *
 * Only matches already on a court's queue get an estimate, and only on the
 * day they're played: a court with no match on it today says nothing, so a
 * tournament's later days keep showing their scheduled times.
 *
 * Every match ahead starts no earlier than its own scheduled time (players
 * turn up for that time), so a schedule with gaps is respected.
 */

const MIN = 60_000;
/** Break between two matches on one court (warm-up, toss, sweeping). */
export const CHANGEOVER_MIN = 3;
/** A live match is never assumed to finish in less than this. */
const MIN_REMAINING_MIN = 5;
/** Finished matches used for the average: a day's recent rhythm. */
const SAMPLE_LIMIT = 12;
/** Fewer samples than this falls back to the format's usual length. */
const MIN_SAMPLES = 3;
/** Differences smaller than this are "on time". */
export const LATE_THRESHOLD_MIN = 10;

export interface PlayEstimate {
  court: string;
  /** Matches before this one on its court, the one playing included. */
  ahead: number;
  /** Estimated start (epoch ms), rounded up to 5 minutes. */
  startAt: number;
  /** True when the match can start straight away. */
  anyMinute: boolean;
  /** Minutes later than the scheduled time, when at least LATE_THRESHOLD_MIN. */
  lateByMin: number | null;
  /** Minutes one match is assumed to take. */
  matchMinutes: number;
  /** Where matchMinutes came from. */
  basis: "today" | "format";
}

/** Usual length of a match by points per game, when today has no history yet. */
export function defaultMatchMinutes(pointsToWin: number | null | undefined): number {
  if (!pointsToWin) return 30;
  if (pointsToWin >= 30) return 20; // single game to 30
  if (pointsToWin >= 21) return 35; // best of three to 21
  if (pointsToWin >= 15) return 25;
  return 15;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Typical match length in minutes from finished matches played today (IST),
 * most recent first. Walkovers, byes and implausible durations are skipped.
 */
export function typicalMatchMinutes(
  finished: MatchView[],
  now: number,
  fallbackPointsToWin?: number | null,
): { minutes: number; basis: "today" | "format" } {
  const today = istDayKey(now);
  const samples = finished
    .filter((v) => v.state === "completed" && v.startedAt && v.endedAt && istDayKey(v.endedAt) === today)
    .sort((a, b) => Date.parse(b.endedAt!) - Date.parse(a.endedAt!))
    .map((v) => (Date.parse(v.endedAt!) - Date.parse(v.startedAt!)) / MIN)
    .filter((m) => Number.isFinite(m) && m >= 5 && m <= 120)
    .slice(0, SAMPLE_LIMIT);
  if (samples.length >= MIN_SAMPLES) return { minutes: Math.round(median(samples)), basis: "today" };
  return { minutes: defaultMatchMinutes(fallbackPointsToWin), basis: "format" };
}

function roundUpTo5Min(ms: number): number {
  const step = 5 * MIN;
  return Math.ceil(ms / step) * step;
}

function parse(at: string | null | undefined): number | null {
  if (!at) return null;
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : null;
}

/**
 * Estimate when `target` starts. `open` is every unfinished match of the
 * tournament (the court queues need all of them); `finished` is recent
 * results of the same tournament, for match lengths.
 */
export function estimateStart(
  target: MatchView,
  open: MatchView[],
  finished: MatchView[],
  now: number,
): PlayEstimate | null {
  if (target.state !== "scheduled" || !target.court) return null;
  const queue = buildCourtQueues(open).find((q) => q.court === target.court);
  if (!queue) return null;
  const waiting = queue.next ? [queue.next, ...queue.following] : [];
  const position = waiting.findIndex((v) => v.id === target.id);
  if (position < 0) return null;

  const today = istDayKey(now);
  const targetAt = parse(target.scheduledAt);
  const courtUsedToday =
    queue.playing.length > 0 ||
    finished.some((v) => v.court === target.court && istDayKey(v.endedAt ?? v.startedAt) === today);
  const scheduledToday = targetAt != null && istDayKey(targetAt) === today;
  // Another day's match: its scheduled time says more than today's queue.
  if (!courtUsedToday && !scheduledToday) return null;
  if (targetAt != null && istDayKey(targetAt) !== today && targetAt > now) return null;

  const { minutes, basis } = typicalMatchMinutes(finished, now, target.pointsToWin);
  const matchMs = minutes * MIN;
  const changeMs = CHANGEOVER_MIN * MIN;

  // When the court frees up: the longest-running live match decides.
  let t = now;
  for (const live of queue.playing) {
    const started = parse(live.startedAt);
    const elapsed = started != null ? Math.max(0, now - started) : matchMs / 2;
    const remaining = Math.max(matchMs - elapsed, MIN_REMAINING_MIN * MIN);
    t = Math.max(t, now + remaining + changeMs);
  }
  for (const ahead of waiting.slice(0, position)) {
    const start = Math.max(t, parse(ahead.scheduledAt) ?? t);
    t = start + matchMs + changeMs;
  }
  const start = Math.max(t, targetAt ?? t);

  const anyMinute = start <= now + 5 * MIN;
  const startAt = anyMinute ? now : roundUpTo5Min(start);
  const lateMin = targetAt != null ? Math.round((startAt - targetAt) / MIN) : null;
  return {
    court: target.court,
    ahead: queue.playing.length + position,
    startAt,
    anyMinute,
    lateByMin: lateMin != null && lateMin >= LATE_THRESHOLD_MIN ? lateMin : null,
    matchMinutes: minutes,
    basis,
  };
}
