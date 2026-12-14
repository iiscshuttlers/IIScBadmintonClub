import { compareStandings, type SeasonStanding } from "@/lib/seasonRace";

/**
 * Season awards for the year in review (/club/review/:year). Pure: the page
 * fetches the season standings, the players seen in earlier seasons, the
 * year's ranking climbers and the admin's Spirit pick, and this decides.
 *
 *  - Player of the Year: most season points (then titles, then wins).
 *  - Best Newcomer: the same, among players with no tournament match in any
 *    earlier year. Left out when there is no earlier season to compare with.
 *  - Most Wins: most wins (then points).
 *  - Most Improved: the biggest overall-ranking climb across the year's
 *    rating tournaments; left out when rank history isn't available.
 *  - Spirit of the Club: chosen by a club admin, stored in site_data
 *    "season_awards" as { "<year>": { "spirit": { player_id, name, note } } }.
 *
 * Players level on every tie-break share an award (at most three names).
 */

export const SEASON_AWARDS_KEY = "season_awards";
const MAX_SHARED = 3;
const NOTE_MAX = 140;

export type AwardId = "player" | "newcomer" | "wins" | "improved" | "spirit";

export interface AwardWinner {
  playerId: string;
  name: string;
  avatarUrl: string | null;
}

export interface SeasonAward {
  id: AwardId;
  title: string;
  winners: AwardWinner[];
  /** "185 points", "9 wins", "#14 → #5". */
  stat: string;
  /** The admin's words for the Spirit award. */
  note?: string | null;
}

export interface SpiritPick {
  player_id: string;
  name: string;
  note?: string | null;
}

/** One year's entry; keys other than `spirit` are kept as stored. */
export interface SeasonAwardsYear {
  spirit?: SpiritPick;
  [key: string]: unknown;
}

export type SeasonAwardsStore = Record<string, SeasonAwardsYear>;

/** Rank climb across the year (lib/yearInReview `Climber`). */
export interface AwardClimber {
  playerId: string;
  from: number;
  to: number;
  up: number;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function parsePick(raw: unknown): SpiritPick | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.player_id !== "string" || !r.player_id.trim()) return null;
  const name = typeof r.name === "string" ? r.name.trim() : "";
  const note = typeof r.note === "string" ? r.note.trim().slice(0, NOTE_MAX) : "";
  return { player_id: r.player_id.trim(), name, note: note || null };
}

/** site_data "season_awards" → a clean store; unknown shapes are dropped. */
export function parseSeasonAwardsStore(raw: unknown): SeasonAwardsStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: SeasonAwardsStore = {};
  for (const [year, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}$/.test(year) || !entry || typeof entry !== "object") continue;
    const rest: SeasonAwardsYear = { ...(entry as Record<string, unknown>) };
    const spirit = parsePick(rest.spirit);
    delete rest.spirit;
    if (spirit) rest.spirit = spirit;
    out[year] = rest;
  }
  return out;
}

export function spiritPickFor(store: SeasonAwardsStore, year: number): SpiritPick | null {
  return store[String(year)]?.spirit ?? null;
}

/**
 * The store with `year`'s Spirit award set (or removed with null). Other
 * years, and other keys of the same year, are kept as they were.
 */
export function withSpiritPick(store: SeasonAwardsStore, year: number, pick: SpiritPick | null): SeasonAwardsStore {
  const key = String(year);
  const next: SeasonAwardsStore = { ...store };
  const entry: SeasonAwardsYear = { ...(next[key] ?? {}) };
  if (pick) {
    const clean = parsePick(pick);
    if (!clean) return store;
    entry.spirit = clean;
  } else {
    delete entry.spirit;
  }
  if (Object.keys(entry).length) next[key] = entry;
  else delete next[key];
  return next;
}

/** Players of `standings` with no tournament match in any earlier year. */
export function newcomers(standings: readonly SeasonStanding[], earlierPlayerIds: readonly string[]): SeasonStanding[] {
  const seen = new Set(earlierPlayerIds);
  return standings.filter((s) => !seen.has(s.player_id));
}

/** The leaders by `cmp`; everyone level with the first (cmp = 0) shares, up to three. */
function leaders<T>(items: readonly T[], cmp: (a: T, b: T) => number): T[] {
  if (items.length === 0) return [];
  const sorted = [...items].sort(cmp);
  return sorted.filter((x) => cmp(x, sorted[0]) === 0).slice(0, MAX_SHARED);
}

const byPoints = (a: SeasonStanding, b: SeasonStanding) => b.points - a.points || b.titles - a.titles || b.wins - a.wins;
const byWins = (a: SeasonStanding, b: SeasonStanding) => b.wins - a.wins || b.points - a.points;

/** Leaders sorted by name for a stable, fair order. */
const sortedWinners = (rows: SeasonStanding[]): AwardWinner[] =>
  [...rows]
    .sort((a, b) => compareStandings(a, b))
    .map((s) => ({ playerId: s.player_id, name: s.full_name, avatarUrl: s.avatar_url }));

export interface SeasonAwardsInput {
  standings: readonly SeasonStanding[];
  /**
   * Player ids with a tournament match in any earlier year; null when that
   * isn't known or there is no earlier season (then no Best Newcomer).
   */
  earlierPlayerIds: readonly string[] | null;
  /** The year's ranking climbers, biggest first (lib/yearInReview `climbers`). */
  climbers?: readonly AwardClimber[];
  spirit?: SpiritPick | null;
  /** Names for players not in the standings (climbers). */
  nameOf?: (playerId: string) => string | undefined;
}

export function computeSeasonAwards(input: SeasonAwardsInput): SeasonAward[] {
  const scored = input.standings.filter((s) => s.points > 0);
  const standingOf = new Map(input.standings.map((s) => [s.player_id, s]));
  const awards: SeasonAward[] = [];

  const top = leaders(scored, byPoints);
  if (top.length) {
    awards.push({ id: "player", title: "Player of the Year", winners: sortedWinners(top), stat: plural(top[0].points, "point") });
  }

  if (input.earlierPlayerIds) {
    const fresh = leaders(newcomers(scored, input.earlierPlayerIds), byPoints);
    if (fresh.length) {
      awards.push({
        id: "newcomer",
        title: "Best Newcomer",
        winners: sortedWinners(fresh),
        stat: `${plural(fresh[0].points, "point")} in a first season`,
      });
    }
  }

  const winners = leaders(
    scored.filter((s) => s.wins > 0),
    byWins,
  );
  if (winners.length) {
    awards.push({ id: "wins", title: "Most Wins", winners: sortedWinners(winners), stat: plural(winners[0].wins, "win") });
  }

  const climbs = leaders(
    (input.climbers ?? []).filter((c) => c.up > 0),
    (a, b) => b.up - a.up || a.to - b.to,
  );
  if (climbs.length) {
    const c = climbs[0];
    awards.push({
      id: "improved",
      title: "Most Improved",
      winners: climbs
        .map((x) => {
          const s = standingOf.get(x.playerId);
          return { playerId: x.playerId, name: s?.full_name || input.nameOf?.(x.playerId) || "Player", avatarUrl: s?.avatar_url ?? null };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
      stat: `#${c.from} → #${c.to} in the club ranking`,
    });
  }

  if (input.spirit) {
    const s = standingOf.get(input.spirit.player_id);
    awards.push({
      id: "spirit",
      title: "Spirit of the Club",
      winners: [
        {
          playerId: input.spirit.player_id,
          name: input.spirit.name || s?.full_name || input.nameOf?.(input.spirit.player_id) || "Player",
          avatarUrl: s?.avatar_url ?? null,
        },
      ],
      stat: "Chosen by the club",
      note: input.spirit.note ?? null,
    });
  }

  return awards;
}

/** Trimmed note, at most 140 characters (what the store keeps). */
export function cleanSpiritNote(note: string): string {
  return note.trim().slice(0, NOTE_MAX);
}

export const SPIRIT_NOTE_MAX = NOTE_MAX;
