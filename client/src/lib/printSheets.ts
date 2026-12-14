/**
 * Paper backup for match day: which matches get a score sheet, in what order,
 * and the order of play per court. Pure; rendered by pages/TournamentPrintPage.
 *
 * Courts are grouped with courtKey ("1", "C1" and "Court 1" are one court).
 * All dates and times are IST (lib/dates).
 */
import { DISCIPLINE_LABELS, courtKey, courtLabel } from "@/lib/matchView";
import { parseDiscipline } from "@/lib/tournamentRoutes";
import { friendlySlotLabel, isByeLabel } from "@/lib/slotLabel";
import { formatDate, formatTime, istDayKey } from "@/lib/dates";

export interface PrintMatch {
  id: string;
  category: string | null;
  match_code: string | null;
  round: number | null;
  round_name: string | null;
  match_number: number | null;
  team1_label: string | null;
  team2_label: string | null;
  court_number: string | null;
  scheduled_at: string | null;
  status: string | null;
  rubber_label?: string | null;
  tie_id?: string | null;
  points_to_win?: number | null;
  best_of_sets?: number | null;
}

/** `?court=` value for matches with no court yet. */
export const NO_COURT = "none";

export interface PrintFilters {
  /** A court as typed ("2", "C2", "Court 2"), or NO_COURT. */
  court: string | null;
  /** IST day, YYYY-MM-DD. */
  day: string | null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parsePrintFilters(search: string | URLSearchParams): PrintFilters {
  const p = typeof search === "string" ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search) : search;
  const court = p.get("court")?.trim() || null;
  const day = p.get("day")?.trim() || null;
  return {
    court: court && (court.toLowerCase() === NO_COURT || courtKey(court)) ? (court.toLowerCase() === NO_COURT ? NO_COURT : court) : null,
    day: day && DAY_RE.test(day) ? day : null,
  };
}

export function printQuery(f: Partial<PrintFilters>): string {
  const q = new URLSearchParams();
  if (f.court) q.set("court", f.court);
  if (f.day) q.set("day", f.day);
  const s = q.toString();
  return s ? `?${s}` : "";
}

const FINISHED = new Set(["completed", "walkover", "cancelled", "abandoned", "retired"]);

/** Court sort key: numbered courts in number order, named courts after, no court last. */
function courtRank(key: string | null): [number, number, string] {
  if (!key) return [2, 0, ""];
  if (/^\d+$/.test(key)) return [0, Number(key), ""];
  return [1, 0, key.toLowerCase()];
}

function compareCourtKeys(a: string | null, b: string | null): number {
  const ra = courtRank(a);
  const rb = courtRank(b);
  return ra[0] - rb[0] || ra[1] - rb[1] || ra[2].localeCompare(rb[2]);
}

function timeOf(m: PrintMatch): number {
  const t = m.scheduled_at ? Date.parse(m.scheduled_at) : NaN;
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
}

/** Court, then time (no time last), then round and match number. */
export function comparePrint(a: PrintMatch, b: PrintMatch): number {
  return (
    compareCourtKeys(courtKey(a.court_number), courtKey(b.court_number)) ||
    timeOf(a) - timeOf(b) ||
    (a.round ?? 0) - (b.round ?? 0) ||
    (a.category ?? "").localeCompare(b.category ?? "") ||
    (a.match_number ?? 0) - (b.match_number ?? 0) ||
    (a.match_code ?? "").localeCompare(b.match_code ?? "")
  );
}

/**
 * Matches that still need a sheet: not finished, not a bye. With a day, the
 * matches planned that day plus any with no time yet (a Club Night has none).
 */
export function printableMatches<T extends PrintMatch>(matches: readonly T[], f: PrintFilters): T[] {
  const wantCourt = f.court === NO_COURT ? NO_COURT : f.court ? courtKey(f.court)?.toLowerCase() ?? null : null;
  return matches
    .filter((m) => !FINISHED.has((m.status ?? "").toLowerCase()))
    .filter((m) => !isByeLabel(m.team1_label) && !isByeLabel(m.team2_label))
    .filter((m) => {
      if (!wantCourt) return true;
      const k = courtKey(m.court_number)?.toLowerCase() ?? null;
      return wantCourt === NO_COURT ? k === null : k === wantCourt;
    })
    .filter((m) => !f.day || !m.scheduled_at || istDayKey(m.scheduled_at) === f.day)
    .sort(comparePrint);
}

export interface CourtGroup<T> {
  /** courtKey, or null for "No court yet". */
  key: string | null;
  label: string;
  matches: T[];
}

/** Order of play: one group per physical court, numbered courts first, unassigned last. */
export function orderOfPlayByCourt<T extends PrintMatch>(matches: readonly T[]): CourtGroup<T>[] {
  const groups = new Map<string, CourtGroup<T>>();
  for (const m of matches) {
    const key = courtKey(m.court_number);
    const id = key?.toLowerCase() ?? "";
    let g = groups.get(id);
    if (!g) {
      g = { key, label: key ? courtLabel(key) : "No court yet", matches: [] };
      groups.set(id, g);
    }
    g.matches.push(m);
  }
  return [...groups.values()]
    .sort((a, b) => compareCourtKeys(a.key, b.key))
    .map((g) => ({ ...g, matches: [...g.matches].sort(comparePrint) }));
}

/** Courts that have matches, for the court picker. */
export function courtChoices(matches: readonly PrintMatch[]): { value: string; label: string }[] {
  const keys = new Map<string, string>();
  let none = false;
  for (const m of matches) {
    const k = courtKey(m.court_number);
    if (k) keys.set(k.toLowerCase(), k);
    else none = true;
  }
  const out = [...keys.values()].sort(compareCourtKeys).map((k) => ({ value: k, label: courtLabel(k) }));
  if (none) out.push({ value: NO_COURT, label: "No court yet" });
  return out;
}

/** IST days that have planned matches, in order. */
export function dayChoices(matches: readonly PrintMatch[]): string[] {
  const days = new Set<string>();
  for (const m of matches) {
    const d = m.scheduled_at ? istDayKey(m.scheduled_at) : null;
    if (d) days.add(d);
  }
  return [...days].sort();
}

/** Split into pages of `perPage` (two score sheets per A4). */
export function sheetPages<T>(items: readonly T[], perPage = 2): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) out.push(items.slice(i, i + perPage));
  return out;
}

export interface ScoreSheet {
  id: string;
  category: string;
  round: string;
  code: string;
  court: string;
  time: string;
  side1: string;
  side2: string;
  /** Number of game boxes per side (three: best of three). */
  games: number;
  /** "Games to 21" style note for the umpire. */
  scoring: string;
}

/** "Men's Singles" for MS; other category names as they are. */
export function categoryName(category: string | null | undefined): string {
  const c = (category ?? "").trim();
  const d = parseDiscipline(c);
  return d ? DISCIPLINE_LABELS[d] : c;
}

function sideText(label: string | null): string {
  const t = friendlySlotLabel(label).trim();
  return t || "To be decided";
}

/** What one paper score sheet shows. */
export function scoreSheetOf(m: PrintMatch): ScoreSheet {
  const cat = categoryName(m.category);
  const to = m.points_to_win && m.points_to_win > 0 ? m.points_to_win : 21;
  const bestOf = m.best_of_sets && m.best_of_sets > 0 ? m.best_of_sets : 3;
  return {
    id: m.id,
    category: [cat, m.rubber_label].filter(Boolean).join(" · "),
    round: m.round_name ?? (m.round ? `Round ${m.round}` : ""),
    code: m.match_code ?? "",
    court: courtKey(m.court_number) ? courtLabel(m.court_number!) : "",
    time: m.scheduled_at ? formatTime(m.scheduled_at) : "",
    side1: sideText(m.team1_label),
    side2: sideText(m.team2_label),
    games: 3,
    scoring: scoringNote(to, bestOf),
  };
}

/** The umpire's reminder: game length, interval, change of ends. */
export function scoringNote(to: number, bestOf: number): string {
  const half = Math.ceil(to / 2);
  if (bestOf <= 1) return `One game to ${to}. Interval when a side reaches ${half}; change ends then.`;
  return `Best of ${bestOf} games to ${to}. Interval when a side reaches ${half}. Change ends after each game, and at ${half} in game ${bestOf}.`;
}

/** "Court 2 · Tue, 15 Dec 2026", or "All courts" when nothing is picked. */
export function printHeading(f: PrintFilters): string {
  const court = f.court === NO_COURT ? "No court yet" : f.court ? courtLabel(f.court) : "All courts";
  const day = f.day ? formatDate(f.day, { weekday: "short" }) : "";
  return [court, day].filter(Boolean).join(" · ");
}
