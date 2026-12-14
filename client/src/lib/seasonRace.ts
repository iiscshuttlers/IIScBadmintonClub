/**
 * The season race: points from the club's individual tournament events in a
 * calendar year, from `season_standings(p_year)` (migration 20261215180000).
 * The club plays 3-5 tournaments a year, so the race follows that cycle.
 *
 * Rules (kept in step with the SQL function):
 *  - 5 points for each event (tournament category) entered,
 *  - 10 per win (walkovers count like W/L does; byes never do),
 *  - 25 more for a title, 10 more for a runner-up.
 *  - Individual events only: team rubbers and TEAM tournaments don't count;
 *    only active, completed and archived tournaments with a start date.
 *
 * Pure: callers fetch. Plain JSON in and out (the query cache is persisted).
 */

export const SEASON_POINTS = { entry: 5, win: 10, title: 25, runnerUp: 10 } as const;

export const SEASON_POINTS_EXPLAINER =
  "5 points for each event entered, 10 per win, 25 more for a title and 10 more for a runner-up. Individual events only.";

/** Statuses whose tournaments count (drafts, trash and cancelled ones never do). */
const COUNTING_STATUSES = new Set(["active", "completed", "archived"]);

/** One row of `season_standings(p_year)`. */
export interface SeasonStanding {
  player_id: string;
  full_name: string;
  avatar_url: string | null;
  points: number;
  wins: number;
  titles: number;
  finals: number;
  entries: number;
  tournaments: number;
}

export interface RankedStanding extends SeasonStanding {
  /** Shared when points, titles and wins are all level ("1, 2, 2, 4"). */
  rank: number;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** RPC rows → typed rows; anything without a player id is dropped. */
export function normalizeStandings(raw: unknown): SeasonStanding[] {
  if (!Array.isArray(raw)) return [];
  const out: SeasonStanding[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    if (typeof row.player_id !== "string" || !row.player_id) continue;
    out.push({
      player_id: row.player_id,
      full_name: typeof row.full_name === "string" ? row.full_name : "",
      avatar_url: typeof row.avatar_url === "string" ? row.avatar_url : null,
      points: num(row.points),
      wins: num(row.wins),
      titles: num(row.titles),
      finals: num(row.finals),
      entries: num(row.entries),
      tournaments: num(row.tournaments),
    });
  }
  return out;
}

/** The race order: points, then titles, then wins, then name (as the SQL orders it). */
export function compareStandings(a: SeasonStanding, b: SeasonStanding): number {
  return b.points - a.points || b.titles - a.titles || b.wins - a.wins || a.full_name.localeCompare(b.full_name);
}

const level = (a: SeasonStanding, b: SeasonStanding) => a.points === b.points && a.titles === b.titles && a.wins === b.wins;

/** Sorted, with competition ranks: players level on points, titles and wins share a rank. */
export function rankStandings(rows: readonly SeasonStanding[]): RankedStanding[] {
  const sorted = [...rows].sort(compareStandings);
  const out: RankedStanding[] = [];
  sorted.forEach((r, i) => {
    const prev = out[i - 1];
    out.push({ ...r, rank: prev && level(prev, r) ? prev.rank : i + 1 });
  });
  return out;
}

/** Season year of a tournament: the calendar year of its start date ("YYYY-…"). */
export function seasonYearOf(startDate: string | null | undefined): number | null {
  const m = /^(\d{4})-/.exec((startDate ?? "").trim());
  return m ? Number(m[1]) : null;
}

export interface SeasonTournamentRow {
  start_date: string | null;
  status?: string | null;
  format_family?: string | null;
}

/** Whether a tournament counts for the season race at all. */
export function countsForSeason(t: SeasonTournamentRow): boolean {
  return (
    COUNTING_STATUSES.has((t.status ?? "").toLowerCase()) &&
    (t.format_family ?? "").toUpperCase() !== "TEAM" &&
    seasonYearOf(t.start_date) != null
  );
}

/**
 * Years the picker offers: every year with a counting tournament, up to and
 * always including `current`, newest first.
 */
export function seasonYears(tournaments: readonly SeasonTournamentRow[], current: number): number[] {
  const years = new Set<number>([current]);
  for (const t of tournaments) {
    if (!countsForSeason(t)) continue;
    const y = seasonYearOf(t.start_date);
    if (y != null && y <= current) years.add(y);
  }
  return Array.from(years).sort((a, b) => b - a);
}

/** `?season=` from the URL: a listed year, else the newest. */
export function pickSeasonYear(raw: string | null | undefined, years: readonly number[]): number | null {
  if (years.length === 0) return null;
  const y = Number((raw ?? "").trim());
  return years.includes(y) ? y : years[0];
}

/** The rankings page opened on the season race. */
export function seasonRacePath(year?: number | null): string {
  return `/players?tab=rankings&view=season${year ? `&season=${year}` : ""}`;
}

// ── Points earned in one tournament (same rules as the SQL) ────────────────

/** The match columns the points rules read. */
export interface SeasonMatchRow {
  category: string | null;
  match_code: string | null;
  round: number | null;
  match_number: number | null;
  team1_label: string | null;
  team2_label: string | null;
  player1_id: string | null;
  player2_id: string | null;
  player3_id: string | null;
  player4_id: string | null;
  status: string;
  winner_side: number | null;
  advances_to_match: string | null;
  advances_to_match_loser?: string | null;
  tie_id: string | null;
}

const isByeLabel = (label: string | null) => (label ?? "").toUpperCase() === "BYE";
const DECIDED = new Set(["completed", "walkover"]);

/** Rows the season rules look at: individual matches with no BYE side. */
export function seasonRows<T extends SeasonMatchRow>(rows: readonly T[]): T[] {
  return rows.filter((m) => m.tie_id == null && !isByeLabel(m.team1_label) && !isByeLabel(m.team2_label));
}

/** Decided with a winner (completed or walkover, winner_side 1 or 2). */
export function isDecidedRow(m: Pick<SeasonMatchRow, "status" | "winner_side">): boolean {
  return DECIDED.has((m.status ?? "").toLowerCase()) && (m.winner_side === 1 || m.winner_side === 2);
}

/** Player ids on side 1 or 2 (player1/player3 and player2/player4). */
export function sideIds(m: SeasonMatchRow, side: 1 | 2): string[] {
  const ids = side === 1 ? [m.player1_id, m.player3_id] : [m.player2_id, m.player4_id];
  return ids.filter((x): x is string => !!x);
}

/** Which side `playerId` is on, or null. */
export function sideOf(m: SeasonMatchRow, playerId: string): 1 | 2 | null {
  if (sideIds(m, 1).includes(playerId)) return 1;
  if (sideIds(m, 2).includes(playerId)) return 2;
  return null;
}

/** DESC with NULLs last, as the SQL orders round and match_number. */
function descNullsLast(a: number | null, b: number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return b - a;
}

/**
 * The last match of each event (category): decided, feeds nothing, not a
 * 3rd-place match; the highest round, then the highest match number.
 * Rows should already be `seasonRows`.
 */
export function finalMatchByCategory<T extends SeasonMatchRow>(rows: readonly T[]): Map<string | null, T> {
  const out = new Map<string | null, T>();
  const candidates = rows
    .filter(
      (m) =>
        m.advances_to_match == null &&
        m.advances_to_match_loser == null &&
        !/3RD/i.test(m.match_code ?? "") &&
        isDecidedRow(m),
    )
    .sort((a, b) => descNullsLast(a.round, b.round) || descNullsLast(a.match_number, b.match_number));
  for (const m of candidates) if (!out.has(m.category)) out.set(m.category, m);
  return out;
}

export interface EventPoints {
  category: string | null;
  wins: number;
  title: boolean;
  runnerUp: boolean;
  points: number;
}

export interface TournamentPoints {
  events: EventPoints[];
  entries: number;
  wins: number;
  titles: number;
  finals: number;
  points: number;
}

/**
 * Season points `playerId` earned in one tournament (its matches, all of
 * them). Returns zeros for a player who didn't take part.
 */
export function tournamentSeasonPoints(allRows: readonly SeasonMatchRow[], playerId: string): TournamentPoints {
  const rows = seasonRows(allRows);
  const finals = finalMatchByCategory(rows);
  const byCategory = new Map<string | null, EventPoints>();
  for (const m of rows) {
    const side = sideOf(m, playerId);
    if (side == null) continue;
    let e = byCategory.get(m.category);
    if (!e) {
      e = { category: m.category, wins: 0, title: false, runnerUp: false, points: 0 };
      byCategory.set(m.category, e);
    }
    if (isDecidedRow(m) && m.winner_side === side) e.wins += 1;
  }
  for (const [category, f] of finals) {
    const e = byCategory.get(category);
    const side = sideOf(f, playerId);
    if (!e || side == null) continue;
    if (f.winner_side === side) e.title = true;
    else e.runnerUp = true;
  }
  const events = Array.from(byCategory.values());
  for (const e of events) {
    e.points = SEASON_POINTS.entry + SEASON_POINTS.win * e.wins + (e.title ? SEASON_POINTS.title : 0) + (e.runnerUp ? SEASON_POINTS.runnerUp : 0);
  }
  return {
    events,
    entries: events.length,
    wins: events.reduce((s, e) => s + e.wins, 0),
    titles: events.filter((e) => e.title).length,
    finals: events.filter((e) => e.title || e.runnerUp).length,
    points: events.reduce((s, e) => s + e.points, 0),
  };
}
