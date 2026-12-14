/**
 * "Suggest seeds" for one category of a tournament (organiser's seeding table).
 *
 * Ranking, best first:
 *  1. Entries with a rating, highest rating first. A player's rating is their
 *     rating for the category's event type (singles / doubles / mixed), else
 *     their overall rating. 1200 (the starting value) or empty counts as no
 *     rating, the same rule as the club rankings (lib/rankingUtils).
 *     A doubles pair uses the mean of both players; if only one has a rating,
 *     that one.
 *  2. Among equal (rounded) ratings, and for entries with no rating: recent
 *     results from the last 12 months, rated or not. Title > final > semi-final,
 *     and a result in the same event type counts a little more.
 *  3. Then the current order.
 * Entries with no rating come after every rated entry; bye entries come last.
 *
 * Only the seeds the draw rules allow (lib/seeding publishedSeedCount) are
 * suggested, and only to entries with a rating or a recent result. Everyone
 * else keeps their current order after the suggested seeds. Pure; plain
 * objects only.
 */
import { daysBetween, istParts, toTimestamp, type DateInput } from "@/lib/dates";
import { displayName } from "@/lib/displayName";
import { disciplineOf } from "@/lib/matchView";
import { sideIds, winningSide } from "@/lib/matchResult";
import { seedsAreSignUpOrder } from "@/lib/registration/drawWarnings";
import { publishedSeedCount } from "@/lib/seeding";
import { formatNumber } from "@/lib/utils";
import type { Discipline } from "@/lib/tournamentRoutes";

export interface SeedCandidateEntry {
  id: string;
  player_id: string | null;
  partner_id: string | null;
  display_name: string | null;
  seed: number | null;
  created_at?: string | null;
}

export interface PlayerRatings {
  elo_rating?: number | null;
  singles_elo?: number | null;
  doubles_elo?: number | null;
  mixed_elo?: number | null;
}

/** A decided final or semi-final of another tournament. */
export interface PastMatch {
  tournament_id: string;
  tournament_name: string;
  /** When it was played (match end, else its schedule, else the tournament's dates). */
  date: string | null;
  category: string | null;
  round_name: string | null;
  match_code: string | null;
  status: string | null;
  winner_side: number | null;
  player1_id: string | null;
  player2_id: string | null;
  player3_id?: string | null;
  player4_id?: string | null;
  team1_label?: string | null;
  team2_label?: string | null;
}

export type ResultStage = "champion" | "runnerUp" | "semi";

export interface RecentResult {
  stage: ResultStage;
  tournamentId: string;
  /** "Open Tournament 2026" (the year is added when the name has none). */
  tournamentLabel: string;
  category: string | null;
  discipline: Discipline | null;
  time: number;
}

export interface SeedSuggestionRow {
  id: string;
  /** 1-based place in the full ranking. */
  rank: number;
  /** Rounded rating used for the ranking, or null. */
  rating: number | null;
  /** The best recent result of the entry (either player for a pair), or null. */
  result: RecentResult | null;
  /** Suggested seed (1..suggested), or null when not suggested as a seed. */
  seed: number | null;
  noRating: boolean;
  isBye: boolean;
  /** One line: "Rating 1,342 · Runner-up, Open Tournament 2026". */
  reason: string;
}

export interface SeedSuggestion {
  /** Seeds the draw rules allow for this many entries. */
  seedCount: number;
  /** Seeds actually suggested (entries with a rating or a recent result). */
  suggested: number;
  /** Every entry, in ranking order. */
  rows: SeedSuggestionRow[];
  byId: Record<string, SeedSuggestionRow>;
  /** New draw order for every entry (1..N): suggested seeds first, then everyone else in their current order. */
  seeds: Record<string, number>;
  /** Entries whose seed number would change. */
  moved: number;
}

export interface SuggestSeedsInput {
  category: string;
  isDoubles: boolean;
  entries: SeedCandidateEntry[];
  ratings: Record<string, PlayerRatings>;
  matches: PastMatch[];
  /** Account names by player id, for entries without a typed name. */
  names?: Record<string, string>;
  now?: DateInput;
  /** The tournament being seeded: its own matches never count. */
  excludeTournamentId?: string | null;
  /** Window for results, in days (default 365). */
  windowDays?: number;
}

/** The starting rating: a player who has never had a rated match. */
export const UNRATED_BASELINE = 1200;

const STAGE_LABEL: Record<ResultStage, string> = {
  champion: "Champion",
  runnerUp: "Runner-up",
  semi: "Semi-finalist",
};
const STAGE_POINTS: Record<ResultStage, number> = { champion: 3, runnerUp: 2, semi: 1 };

const RATING_KEY: Record<Discipline, keyof PlayerRatings> = {
  MS: "singles_elo",
  WS: "singles_elo",
  MD: "doubles_elo",
  WD: "doubles_elo",
  XD: "mixed_elo",
};

const isRated = (v: number | null | undefined): v is number =>
  v != null && Number.isFinite(v) && v !== UNRATED_BASELINE;

/** A player's rating for an event type, else their overall rating; null when they have none. */
export function playerRating(
  r: PlayerRatings | null | undefined,
  discipline: Discipline | null,
): { value: number; overall: boolean } | null {
  if (!r) return null;
  const key = discipline ? RATING_KEY[discipline] : null;
  if (key && isRated(r[key] as number | null | undefined)) return { value: r[key] as number, overall: false };
  if (isRated(r.elo_rating)) return { value: r.elo_rating, overall: !!key };
  return null;
}

const isThirdPlace = (m: PastMatch) => /3rd|third/i.test(m.round_name ?? "") || /_3RD_/i.test(m.match_code ?? "");
/** Same rule as lib/myCertificates and the club records. */
const isFinal = (m: PastMatch) =>
  !isThirdPlace(m) && (/(^|\s)(grand\s+)?final$/i.test((m.round_name ?? "").trim()) || /_F_\d+$/i.test(m.match_code ?? ""));
const isSemi = (m: PastMatch) => !isThirdPlace(m) && (/semi/i.test(m.round_name ?? "") || /_SF_\d+$/i.test(m.match_code ?? ""));
const isByeLabel = (s: string | null | undefined) => /\bbye\b/i.test(s ?? "");

function tournamentLabel(name: string, time: number): string {
  const n = name.trim();
  if (/\b(19|20)\d{2}\b/.test(n)) return n;
  const year = istParts(time)?.year;
  if (!n) return year ? `Tournament ${year}` : "a tournament";
  return year ? `${n} ${year}` : n;
}

/** Each player's finals and semi-finals from the last `windowDays` days, newest first. */
export function recentResults(
  matches: readonly PastMatch[],
  opts: { now?: DateInput; excludeTournamentId?: string | null; windowDays?: number } = {},
): Record<string, RecentResult[]> {
  const now = opts.now ?? new Date();
  const windowDays = opts.windowDays ?? 365;
  const out: Record<string, RecentResult[]> = {};
  for (const m of matches) {
    if (opts.excludeTournamentId && m.tournament_id === opts.excludeTournamentId) continue;
    if (m.status !== "completed" && m.status !== "walkover") continue;
    if (isByeLabel(m.team1_label) || isByeLabel(m.team2_label)) continue;
    const winner = winningSide(m);
    if (!winner) continue;
    const final = isFinal(m);
    if (!final && !isSemi(m)) continue;
    const time = toTimestamp(m.date);
    if (!Number.isFinite(time)) continue;
    const age = daysBetween(m.date, now);
    if (!Number.isFinite(age) || age > windowDays) continue;

    const base = {
      tournamentId: m.tournament_id,
      tournamentLabel: tournamentLabel(m.tournament_name ?? "", time),
      category: m.category,
      discipline: disciplineOf(m.category, m.match_code),
      time,
    };
    const loser = winner === 1 ? 2 : 1;
    const add = (ids: string[], stage: ResultStage) => {
      for (const id of ids) (out[id] ??= []).push({ stage, ...base });
    };
    if (final) {
      add(sideIds(m, winner), "champion");
      add(sideIds(m, loser), "runnerUp");
    } else {
      // Semi-final winners reached the final; their result comes from it.
      add(sideIds(m, loser), "semi");
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => b.time - a.time);
  return out;
}

function resultPoints(r: RecentResult, discipline: Discipline | null): number {
  return STAGE_POINTS[r.stage] * 2 + (discipline && r.discipline === discipline ? 1 : 0);
}

function bestResult(list: readonly RecentResult[], discipline: Discipline | null): RecentResult | null {
  let best: RecentResult | null = null;
  for (const r of list) {
    if (!best) { best = r; continue; }
    const d = resultPoints(r, discipline) - resultPoints(best, discipline);
    if (d > 0 || (d === 0 && r.time > best.time)) best = r;
  }
  return best;
}

function resultLabel(r: RecentResult, discipline: Discipline | null): string {
  const otherEvent = r.category && (!discipline || r.discipline !== discipline) ? ` in ${r.category}` : "";
  return `${STAGE_LABEL[r.stage]}${otherEvent}, ${r.tournamentLabel}`;
}

const sameResult = (a: RecentResult, b: RecentResult) =>
  a.tournamentId === b.tournamentId && a.category === b.category && a.stage === b.stage;

/** Matches lib/repechageBracket isByeEntry: an unlinked entry named BYE or Buffer Player. */
const isByeEntry = (e: SeedCandidateEntry) =>
  !e.player_id && /^(bye|buffer(\s+player)?)$/i.test((e.display_name ?? "").trim());

interface Ranked {
  entry: SeedCandidateEntry;
  order: number;
  isBye: boolean;
  rating: number | null;
  best: number;
  total: number;
  latest: number;
  result: RecentResult | null;
  reason: string;
}

export function suggestSeeds(input: SuggestSeedsInput): SeedSuggestion {
  const discipline = disciplineOf(input.category);
  const results = recentResults(input.matches, {
    now: input.now,
    excludeTournamentId: input.excludeTournamentId,
    windowDays: input.windowDays,
  });

  // Current order: by seed, then list order (an entry without a seed goes last).
  const current = input.entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry.seed ?? Number.MAX_SAFE_INTEGER) - (b.entry.seed ?? Number.MAX_SAFE_INTEGER) || a.index - b.index);
  const orderOf = new Map(current.map((c, i) => [c.entry.id, i]));

  const ranked: Ranked[] = input.entries.map((entry) => {
    const order = orderOf.get(entry.id) ?? 0;
    const typed = (entry.display_name ?? "").split("&").map((s) => s.trim());
    const nameOf = (id: string | null, slot: 0 | 1) =>
      displayName(typed[slot] || (id ? input.names?.[id] : "") || (slot === 0 ? "Player 1" : "Partner"));

    if (isByeEntry(entry)) {
      return { entry, order, isBye: true, rating: null, best: 0, total: 0, latest: 0, result: null, reason: "Bye entry" };
    }

    const players = (input.isDoubles ? [entry.player_id, entry.partner_id] : [entry.player_id]).map((id, slot) => ({
      id,
      name: nameOf(id, slot as 0 | 1),
      rating: id ? playerRating(input.ratings[id], discipline) : null,
      results: id ? results[id] ?? [] : [],
    }));

    // Rating
    const rated = players.filter((p) => p.rating);
    let rating: number | null = null;
    let ratingText: string;
    if (rated.length === 0) {
      ratingText = players.some((p) => p.id) ? "No rating" : "No rating · no linked account";
    } else if (rated.length === 1) {
      const only = rated[0];
      rating = Math.round(only.rating!.value);
      ratingText = `${only.rating!.overall ? "Overall rating" : "Rating"} ${formatNumber(rating)}`;
      if (players.length > 1) ratingText += `, ${only.name} only`;
    } else {
      rating = Math.round(rated.reduce((s, p) => s + p.rating!.value, 0) / rated.length);
      const overall = rated.filter((p) => p.rating!.overall).map((p) => p.name);
      ratingText = `Pair rating ${formatNumber(rating)}${overall.length ? ` (overall for ${overall.join(" and ")})` : ""}`;
    }

    // Recent results: the pair's best, then both players' together.
    const bests = players.map((p) => bestResult(p.results, discipline));
    const owner = bests.reduce<number>((bi, r, i) => {
      if (!r) return bi;
      if (bi < 0) return i;
      const d = resultPoints(r, discipline) - resultPoints(bests[bi]!, discipline);
      return d > 0 || (d === 0 && r.time > bests[bi]!.time) ? i : bi;
    }, -1);
    const result = owner >= 0 ? bests[owner] : null;
    const best = result ? resultPoints(result, discipline) : 0;
    const total = bests.reduce((s, r) => s + (r ? resultPoints(r, discipline) : 0), 0);
    const latest = Math.max(0, ...players.flatMap((p) => p.results.map((r) => r.time)));

    let resultText = "";
    if (result) {
      const shared = players.length > 1 && players.every((p) => p.results.some((r) => sameResult(r, result)));
      resultText = `${players.length > 1 && !shared ? `${players[owner].name}: ` : ""}${resultLabel(result, discipline)}`;
    }

    return {
      entry,
      order,
      isBye: false,
      rating,
      best,
      total,
      latest,
      result,
      reason: resultText ? `${ratingText} · ${resultText}` : ratingText,
    };
  });

  ranked.sort((a, b) => {
    if (a.isBye !== b.isBye) return a.isBye ? 1 : -1;
    if ((a.rating == null) !== (b.rating == null)) return a.rating == null ? 1 : -1;
    if (a.rating != null && b.rating != null && a.rating !== b.rating) return b.rating - a.rating;
    return b.best - a.best || b.total - a.total || b.latest - a.latest || a.order - b.order;
  });

  const seedCount = publishedSeedCount(input.entries.length);
  const eligible = ranked.filter((r) => !r.isBye && (r.rating != null || r.result != null));
  const seeded = eligible.slice(0, seedCount);
  const seededIds = new Set(seeded.map((r) => r.entry.id));

  const newOrder = [
    ...seeded.map((r) => r.entry.id),
    ...current.map((c) => c.entry.id).filter((id) => !seededIds.has(id)),
  ];
  const seeds: Record<string, number> = {};
  newOrder.forEach((id, i) => { seeds[id] = i + 1; });

  const rows: SeedSuggestionRow[] = ranked.map((r, i) => ({
    id: r.entry.id,
    rank: i + 1,
    rating: r.rating,
    result: r.result,
    seed: seededIds.has(r.entry.id) ? seeds[r.entry.id] : null,
    noRating: !r.isBye && r.rating == null,
    isBye: r.isBye,
    reason: r.reason,
  }));
  const byId: Record<string, SeedSuggestionRow> = {};
  for (const row of rows) byId[row.id] = row;

  return {
    seedCount,
    suggested: seeded.length,
    rows,
    byId,
    seeds,
    moved: input.entries.filter((e) => e.seed !== seeds[e.id]).length,
  };
}

/**
 * True when the category's seeds look chosen by someone (not empty and not
 * just sign-up order), so replacing them needs a yes first. When sign-up
 * times are missing it can't tell, so it says yes.
 */
export function seedsWereSet(entries: readonly SeedCandidateEntry[]): boolean {
  if (entries.every((e) => e.seed == null)) return false;
  if (entries.some((e) => !e.created_at)) return true;
  return !seedsAreSignUpOrder(
    entries.map((e) => ({ id: e.id, category: "", player_id: e.player_id, partner_id: e.partner_id, seed: e.seed, created_at: e.created_at })),
  );
}
