/**
 * "Tell me when entries open" (migration 20261222110000).
 *
 * summariseEntryWindows is the twin of SQL `tournament_entries_window`: the
 * tournament-level entries state from its categories' windows (see window.ts).
 *
 * | state    | when                                                    |
 * |----------|---------------------------------------------------------|
 * | open     | some category is open or closing soon                   |
 * | not_open | none open, some not open yet (opensAt = earliest)       |
 * | closed   | every category locked                                   |
 * | hidden   | no categories, or the flag is off / TEAM / not upcoming |
 */
import type { RegistrationWindow } from "./window";

export type EntriesState = "hidden" | "not_open" | "open" | "closed";

export interface EntriesSummary {
  state: EntriesState;
  /** Earliest opening among categories not open yet. */
  opensAt: string | null;
  /** Earliest deadline among open categories. */
  closesAt: string | null;
  /** Some open category closes within 24 hours. */
  closingSoon: boolean;
}

function earliest(values: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = Infinity;
  for (const v of values) {
    if (!v) continue;
    const t = Date.parse(v);
    if (Number.isFinite(t) && t < bestMs) {
      bestMs = t;
      best = v;
    }
  }
  return best;
}

export function summariseEntryWindows(windows: readonly (RegistrationWindow | null | undefined)[]): EntriesSummary {
  const list = windows.filter((w): w is RegistrationWindow => !!w);
  const open = list.filter((w) => w.state === "open" || w.state === "closing_soon");
  const notOpen = list.filter((w) => w.state === "not_open");
  const state: EntriesState = open.length
    ? "open"
    : notOpen.length
      ? "not_open"
      : list.some((w) => w.state === "locked")
        ? "closed"
        : "hidden";
  return {
    state,
    opensAt: earliest(notOpen.map((w) => w.opensAt)),
    closesAt: earliest(open.map((w) => w.closesAt)),
    closingSoon: open.some((w) => w.state === "closing_soon"),
  };
}

export interface EntryAlertState {
  /** false until the migration is applied (the toggle hides). */
  available: boolean;
  subscribed: boolean;
  canManage: boolean;
  /** Managers: people waiting for the opening alert. */
  waiting: number | null;
  /** Managers: people already told entries opened. */
  alerted: number | null;
}

export const EMPTY_ENTRY_ALERT: EntryAlertState = {
  available: false,
  subscribed: false,
  canManage: false,
  waiting: null,
  alerted: null,
};

export function parseEntryAlertPayload(data: unknown): EntryAlertState {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    available: true,
    subscribed: d.subscribed === true,
    canManage: d.can_manage === true,
    waiting: num(d.waiting),
    alerted: num(d.alerted),
  };
}

/** Organiser line, or null when there's nothing to say. */
export function waitingText(s: Pick<EntryAlertState, "waiting" | "alerted">): string | null {
  const w = s.waiting ?? 0;
  const a = s.alerted ?? 0;
  const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
  if (w > 0 && a > 0) return `${people(w)} waiting for an alert when entries open · ${people(a)} already told`;
  if (w > 0) return `${people(w)} waiting for an alert when entries open`;
  if (a > 0) return `${people(a)} told when entries opened`;
  return null;
}
