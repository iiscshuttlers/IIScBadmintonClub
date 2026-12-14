import type { ArchivedTournament } from "@/data/tournamentArchive";
import { isFinal } from "@/lib/clubRecords";
import { formatDateRange, formatMonthYear, istDayKey, istParts, todayIST, type DateInput } from "@/lib/dates";
import { matchFacts } from "@/lib/matchStats";
import { buildSeedIndex, toMatchView, type MatchRow, type MatchSide, type MatchView } from "@/lib/matchView";
import type { RankChangeRow } from "@/lib/rankChanges";
import { isSeedUpset } from "@/lib/tournamentStats";
import { DISCIPLINES } from "@/lib/tournamentRoutes";

/**
 * The club's "year in review" page (/club/review/:year). Pure: callers fetch,
 * this file decides what each block shows. Plain JSON output.
 *
 * Rules:
 *  - A tournament belongs to the IST calendar year it starts in. Drafts,
 *    trashed and cancelled tournaments never count, whatever RLS returns.
 *  - "Played" = completed, both sides real (no bye, no empty slot) and not a
 *    forfeit entered as a 0-point score. Walkovers and byes never make an
 *    upset or the longest match.
 *  - Champions come from each category's decided final (the records-book rule
 *    in lib/clubRecords), team events from their final tie, and results-only
 *    archive events from their published winners.
 */

/** First year the site has results for; the page offers no "previous year" link before it. */
export const FIRST_REVIEW_YEAR = 2024;
/** Statuses that never appear on a public summary. */
const HIDDEN_STATUSES = new Set(["draft", "deleted", "cancelled"]);

export function yearReviewPath(year: number): string {
  return `/club/review/${year}`;
}

/** The year the Club page features: this year in December, last year in January, else none. */
export function featuredReviewYear(now: DateInput = new Date()): number | null {
  const p = istParts(now);
  if (!p) return null;
  if (p.month === 12) return p.year;
  if (p.month === 1) return p.year - 1;
  return null;
}

/** `:year` from the URL; missing, malformed or future years fall back to the current IST year. */
export function parseReviewYear(raw: string | null | undefined, now: DateInput = new Date()): number {
  const current = istParts(now)?.year ?? 2026;
  const t = (raw ?? "").trim();
  if (!/^\d{4}$/.test(t)) return current;
  const y = Number(t);
  return y >= 2000 && y <= current ? y : current;
}

// ── Tournaments ─────────────────────────────────────────────────────────────

export interface TournamentRow {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
  year?: number | null;
}

export interface ReviewTournament {
  id: string;
  /** Archive events link by slug (lib/tournamentRoutes tournamentLink). */
  slug?: string | null;
  name: string;
  /** "YYYY-MM-DD", or a partial "YYYY-MM" / "YYYY" for archive events. */
  startDate: string | null;
  endDate: string | null;
  source: "db" | "archive";
  /** Matches played in it that this site recorded. */
  matches: number;
}

/** IST calendar year a tournament starts in (end date, then the `year` column, as fallbacks). */
export function tournamentYear(t: Pick<TournamentRow, "start_date" | "end_date" | "year">): number | null {
  const key = istDayKey(t.start_date ?? t.end_date ?? null);
  if (key) return Number(key.slice(0, 4));
  return typeof t.year === "number" ? t.year : null;
}

/** Visible tournaments starting in `year` (drafts, trash and cancelled ones removed). */
export function tournamentsInYear<T extends TournamentRow>(rows: readonly T[], year: number): T[] {
  return rows.filter((t) => !HIDDEN_STATUSES.has((t.status ?? "").toLowerCase()) && tournamentYear(t) === year);
}

const normName = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Results-only archive events of `year` that the database doesn't already hold (same id or name). */
export function archiveEventsForYear(
  archive: readonly ArchivedTournament[],
  year: number,
  dbTournaments: ReadonlyArray<Pick<TournamentRow, "id" | "name">>,
): ArchivedTournament[] {
  const ids = new Set(dbTournaments.map((t) => t.id));
  const names = new Set(dbTournaments.map((t) => normName(t.name)));
  return archive.filter(
    (a) =>
      a.status !== "draft" &&
      a.status !== "upcoming" &&
      a.startDate.slice(0, 4) === String(year) &&
      !ids.has(a.id) &&
      !names.has(normName(a.name)),
  );
}

/** Date text for the tournament list: "16–18 Oct 2026", "December 2025", or null for a bare year. */
export function reviewDateText(t: Pick<ReviewTournament, "startDate" | "endDate">): string | null {
  const s = t.startDate ?? "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return formatDateRange(s, t.endDate ?? s);
  if (/^\d{4}-\d{2}$/.test(s)) return formatMonthYear(`${s}-01`) || null;
  return null;
}

// ── Matches ─────────────────────────────────────────────────────────────────

export interface SeedRow {
  tournament_id: string;
  category: string | null;
  player_id: string | null;
  partner_id: string | null;
  seed: number | null;
}

/** Match views with each tournament's published seeds (lib/seeding decides which). */
export function buildYearViews(rows: readonly MatchRow[], participants: readonly SeedRow[]): MatchView[] {
  const byTournament: Record<string, SeedRow[]> = {};
  for (const p of participants) (byTournament[p.tournament_id] ??= []).push(p);
  const seeds: Record<string, ReturnType<typeof buildSeedIndex>> = {};
  for (const [id, list] of Object.entries(byTournament)) seeds[id] = buildSeedIndex(list);
  return rows.map((r) => toMatchView(r, seeds[r.tournament_id]));
}

const realSides = (v: MatchView) => v.sides.every((s) => !s.isBye && !s.isTbd);

/** Completed between two real sides, and not a forfeit typed in as a 0-point score. */
export function isPlayedMatch(v: MatchView): boolean {
  return v.state === "completed" && realSides(v) && !matchFacts(v).conceded;
}

// ── Output ──────────────────────────────────────────────────────────────────

export interface ReviewSide {
  label: string;
  playerIds: string[];
  seed?: number | null;
}

export interface ChampionRow {
  key: string;
  category: string;
  winner: ReviewSide;
  runnerUp: ReviewSide | null;
  /** The final, when this site recorded it. */
  matchId: string | null;
  walkover: boolean;
}

export interface TournamentChampions {
  tournament: ReviewTournament;
  rows: ChampionRow[];
}

export interface MatchHighlight {
  matchId: string;
  tournamentId: string;
  tournamentName: string;
  sides: [ReviewSide, ReviewSide];
  /** Index into `sides` of the winner. */
  winner: 0 | 1;
  /** "Men's Singles · Quarter-Final · 21–18, 21–19" */
  detail: string;
  value: number;
}

export interface PlayerTally {
  playerId: string;
  /** Singles label, for when the players table has no name; "" for players only seen in pairs. */
  fallbackName: string;
  matches: number;
  wins: number;
}

export interface Climber {
  playerId: string;
  from: number;
  to: number;
  up: number;
}

export interface ReviewPhoto {
  url: string;
  title: string;
  album: string;
}

export interface TeamFinalInput {
  tournamentId: string;
  winner: string;
  runnerUp: string | null;
}

export interface GalleryInput {
  url?: string | null;
  title?: string | null;
  category?: string | null;
  subfolder?: string | null;
  hidden?: boolean | null;
}

export interface YearInReview {
  year: number;
  headline: { tournaments: number; matches: number; players: number; games: number; points: number };
  tournaments: ReviewTournament[];
  champions: TournamentChampions[];
  upsets: MatchHighlight[];
  climbers: Climber[];
  mostMatches: PlayerTally[];
  longestMatches: MatchHighlight[];
  photos: ReviewPhoto[];
  /** True when nothing at all was recorded for the year. */
  empty: boolean;
}

export interface YearInReviewInput {
  year: number;
  /** Database tournaments already narrowed to the year (tournamentsInYear). */
  tournaments: readonly TournamentRow[];
  /** Results-only archive events for the year (archiveEventsForYear). */
  archive?: readonly ArchivedTournament[];
  views: readonly MatchView[];
  teamFinals?: readonly TeamFinalInput[];
  rankChanges?: readonly RankChangeRow[];
  gallery?: readonly GalleryInput[];
  /** "YYYY-MM-DD" (IST); tournaments that haven't started and have no results are left out. */
  today?: string;
}

const UPSET_LIMIT = 5;
const CLIMBER_LIMIT = 5;
const PHOTO_LIMIT = 6;

/** Entries tied with the `n`th are all kept, up to `cap`. */
function topWithTies<T>(items: T[], score: (t: T) => number, n: number, cap = n + 2): T[] {
  const sorted = [...items].sort((a, b) => score(b) - score(a));
  if (sorted.length <= n) return sorted;
  const cut = score(sorted[n - 1]);
  return sorted.filter((t, i) => i < n || score(t) === cut).slice(0, cap);
}

const side = (s: MatchSide, withSeed = false): ReviewSide =>
  withSeed ? { label: s.label, playerIds: [...s.playerIds], seed: s.seed } : { label: s.label, playerIds: [...s.playerIds] };

/** Game scores, from side 1's view or (`from` = 1) side 2's. */
function scoreText(v: MatchView, from: 0 | 1 = 0): string {
  if (!v.games.length) return v.scoreText ?? "";
  return v.games.map((g) => (from === 0 ? `${g.side1}–${g.side2}` : `${g.side2}–${g.side1}`)).join(", ");
}

function categoryOrder(category: string): number {
  const i = (DISCIPLINES as readonly string[]).indexOf(category);
  return i === -1 ? DISCIPLINES.length : i;
}

/**
 * Fallback name per player id: the label for a singles side. A pair's label
 * order doesn't always match player1/player3, so pairs get "" and the page
 * names them from the players table (usePlayerNames).
 */
function namesFor(s: MatchSide): string[] {
  return s.playerIds.length === 1 ? [s.label.trim()] : s.playerIds.map(() => "");
}

/** Team final ties: the "FINAL" tie code or a round ending in "Final" (not semi, quarter, 3rd place or play-in). */
export function isTeamFinalTie(roundName: string | null | undefined, tieCode: string | null | undefined): boolean {
  if ((tieCode ?? "").toUpperCase() === "FINAL") return true;
  const r = (roundName ?? "").trim();
  return /(^|\s)(grand\s+)?final$/i.test(r) && !/semi|quarter|3rd|third|play-?in/i.test(r);
}

/**
 * Upset rule (same as the tournament Stats tab): a top-20 seed lost to an
 * unseeded or lower-seeded side. Bigger seed gaps rank higher; an unseeded
 * winner counts as seed 99.
 */
export function upsetsFrom(views: readonly MatchView[], nameOf: (tournamentId: string) => string, limit = UPSET_LIMIT): MatchHighlight[] {
  const rows: Array<MatchHighlight & { loserSeed: number; round: number }> = [];
  for (const v of views) {
    if (!isPlayedMatch(v)) continue;
    const w = v.sides[0].isWinner ? 0 : v.sides[1].isWinner ? 1 : null;
    if (w == null) continue;
    const winner = v.sides[w];
    const loser = v.sides[w === 0 ? 1 : 0];
    if (!isSeedUpset(winner.seed, loser.seed)) continue;
    rows.push({
      matchId: v.id,
      tournamentId: v.tournamentId,
      tournamentName: nameOf(v.tournamentId),
      sides: [side(v.sides[0], true), side(v.sides[1], true)],
      winner: w,
      // The line reads "winner beat loser", so the score is the winner's.
      detail: [v.categoryLabel, v.roundName, scoreText(v, w)].filter(Boolean).join(" · "),
      value: (winner.seed ?? 99) - loser.seed!,
      loserSeed: loser.seed!,
      round: v.round ?? 0,
    });
  }
  return rows
    .sort((a, b) => b.value - a.value || a.loserSeed - b.loserSeed || b.round - a.round)
    .slice(0, limit)
    .map(({ loserSeed: _l, round: _r, ...r }) => r);
}

/**
 * Overall-ranking movement across the year's rating tournaments: the rank
 * before the first one a player was ranked going into, against the rank after
 * the last one they were ranked coming out of. Only risers are listed.
 */
export function yearClimbers(rows: readonly RankChangeRow[], tournamentIds: readonly string[], limit = CLIMBER_LIMIT): Climber[] {
  const ids = new Set(tournamentIds);
  const ordered = rows
    .filter((r) => ids.has(r.tournament_id))
    .sort(
      (a, b) =>
        (a.start_date ?? "").localeCompare(b.start_date ?? "") ||
        (a.end_date ?? "").localeCompare(b.end_date ?? "") ||
        a.tournament_id.localeCompare(b.tournament_id),
    );
  const order = new Map<string, number>();
  for (const r of ordered) if (!order.has(r.tournament_id)) order.set(r.tournament_id, order.size);

  const first = new Map<string, { rank: number; at: number }>();
  const last = new Map<string, { rank: number; at: number }>();
  for (const r of ordered) {
    const at = order.get(r.tournament_id)!;
    if (r.rank_before != null && !first.has(r.player_id)) first.set(r.player_id, { rank: r.rank_before, at });
    if (r.rank_after != null) last.set(r.player_id, { rank: r.rank_after, at });
  }
  const out: Climber[] = [];
  for (const [playerId, f] of first) {
    const l = last.get(playerId);
    if (!l || l.at < f.at || l.rank >= f.rank) continue;
    out.push({ playerId, from: f.rank, to: l.rank, up: f.rank - l.rank });
  }
  return out.sort((a, b) => b.up - a.up || a.to - b.to || a.playerId.localeCompare(b.playerId)).slice(0, limit);
}

/**
 * Up to `limit` photos from albums of the year: the album name carries the
 * year ("Farewell-2026") or is the name of one of the year's tournaments.
 * Hidden photos are skipped; albums take turns so one album can't fill it.
 */
export function photosForYear(
  items: readonly GalleryInput[],
  year: number,
  tournamentNames: readonly string[] = [],
  limit = PHOTO_LIMIT,
): ReviewPhoto[] {
  const yearToken = new RegExp(`(^|[^0-9])${year}([^0-9]|$)`);
  const names = new Set(tournamentNames.map(normName).filter(Boolean));
  const albums = new Map<string, ReviewPhoto[]>();
  for (const item of items) {
    if (!item?.url || item.hidden) continue;
    const album = (item.subfolder || item.category || "").trim();
    if (!album) continue;
    if (!yearToken.test(album) && !names.has(normName(album))) continue;
    const list = albums.get(album) ?? [];
    list.push({ url: item.url, title: (item.title ?? "").trim() || album, album });
    albums.set(album, list);
  }
  const lists = Array.from(albums.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, list]) => list);
  const out: ReviewPhoto[] = [];
  for (let i = 0; out.length < limit && lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      if (i < l.length && out.length < limit) out.push(l[i]);
    }
  }
  return out;
}

/** A Cloudinary photo scaled down for a grid tile (originals are ~4000px); other URLs pass through. */
export function photoThumbUrl(url: string, width = 600): string {
  if (!url.includes("res.cloudinary.com") || !url.includes("/upload/")) return url;
  if (/\/upload\/[^/]*\bw_\d+/.test(url)) return url;
  return url.includes("/upload/f_auto,q_auto/")
    ? url.replace("/upload/f_auto,q_auto/", `/upload/f_auto,q_auto,c_limit,w_${width}/`)
    : url.replace("/upload/", `/upload/f_auto,q_auto,c_limit,w_${width}/`);
}

export function computeYearInReview(input: YearInReviewInput): YearInReview {
  const { year } = input;
  const today = input.today ?? todayIST();
  const yearTournaments = tournamentsInYear(input.tournaments, year);
  const dbIds = new Set(yearTournaments.map((t) => t.id));
  const views = input.views.filter((v) => dbIds.has(v.tournamentId));
  const played = views.filter(isPlayedMatch);

  // Tournament list: started (IST) or with results; upcoming ones aren't "held" yet.
  const playedBy: Record<string, number> = {};
  for (const v of played) playedBy[v.tournamentId] = (playedBy[v.tournamentId] ?? 0) + 1;
  const decidedIn = new Set(views.filter((v) => v.state === "completed" || v.state === "walkover").map((v) => v.tournamentId));
  const db: ReviewTournament[] = yearTournaments
    .filter((t) => decidedIn.has(t.id) || (istDayKey(t.start_date ?? t.end_date ?? null) ?? "9999") <= today)
    .map((t) => ({
      id: t.id,
      name: t.name,
      startDate: istDayKey(t.start_date ?? null),
      endDate: istDayKey(t.end_date ?? null),
      source: "db" as const,
      matches: playedBy[t.id] ?? 0,
    }));
  const archive: ReviewTournament[] = (input.archive ?? []).map((a) => ({
    id: a.id,
    slug: a.slug,
    name: a.name,
    startDate: a.startDate,
    endDate: null,
    source: "archive" as const,
    matches: 0,
  }));
  // Oldest first; an archive event known only by its year goes last.
  const sortKey = (t: ReviewTournament) => (t.startDate && t.startDate.length > 4 ? t.startDate : `${year}-13`);
  const tournaments = [...db, ...archive].sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || a.name.localeCompare(b.name));
  const shown = new Set(db.map((t) => t.id));
  const byId = new Map(tournaments.map((t) => [t.id, t]));
  const nameOf = (id: string) => byId.get(id)?.name ?? "";

  // Headline numbers.
  const people = new Set<string>();
  let games = 0;
  let points = 0;
  for (const v of played) {
    for (const s of v.sides) {
      if (s.playerIds.length) s.playerIds.forEach((id) => people.add(`id:${id}`));
      else s.label.split(/\s*[&/]\s*/).map(normName).filter(Boolean).forEach((n) => people.add(`name:${n}`));
    }
    const f = matchFacts(v);
    games += f.games;
    points += f.totalPoints;
  }

  // Champions, in tournament order.
  const champions: TournamentChampions[] = [];
  for (const t of tournaments) {
    const rows: ChampionRow[] = [];
    if (t.source === "db") {
      const finals = views
        .filter(
          (v) =>
            v.tournamentId === t.id &&
            !v.tieId &&
            (v.state === "completed" || v.state === "walkover") &&
            isFinal(v) &&
            !/semi|quarter/i.test(v.roundName) &&
            realSides(v) &&
            v.sides.some((s) => s.isWinner),
        )
        .sort(
          (a, b) =>
            categoryOrder(a.discipline ?? "") - categoryOrder(b.discipline ?? "") ||
            a.categoryLabel.localeCompare(b.categoryLabel),
        );
      for (const v of finals) {
        const w = v.sides[0].isWinner ? 0 : 1;
        rows.push({
          key: v.id,
          category: v.categoryLabel || "Final",
          winner: side(v.sides[w]),
          runnerUp: side(v.sides[w === 0 ? 1 : 0]),
          matchId: v.id,
          walkover: v.state === "walkover",
        });
      }
      for (const [i, f] of (input.teamFinals ?? []).filter((f) => f.tournamentId === t.id && f.winner).entries()) {
        rows.push({
          key: `team-${t.id}-${i}`,
          category: "Team event",
          winner: { label: f.winner, playerIds: [] },
          runnerUp: f.runnerUp ? { label: f.runnerUp, playerIds: [] } : null,
          matchId: null,
          walkover: false,
        });
      }
    } else {
      const a = (input.archive ?? []).find((x) => x.id === t.id);
      for (const [i, w] of (a?.winners ?? []).entries()) {
        if (!w.winner) continue;
        rows.push({
          key: `${t.id}-${i}`,
          category: w.category,
          winner: { label: w.winner, playerIds: [] },
          runnerUp: w.runnerUp ? { label: w.runnerUp, playerIds: [] } : null,
          matchId: null,
          walkover: false,
        });
      }
      if (!a?.winners?.length && a?.podium?.[0]) {
        rows.push({
          key: `${t.id}-podium`,
          category: "Team event",
          winner: { label: a.podium[0], playerIds: [] },
          runnerUp: a.podium[1] ? { label: a.podium[1], playerIds: [] } : null,
          matchId: null,
          walkover: false,
        });
      }
    }
    if (rows.length) champions.push({ tournament: t, rows });
  }

  // Most matches played (players with an id, so the row can link to a profile).
  const tally = new Map<string, PlayerTally>();
  for (const v of played) {
    v.sides.forEach((s) => {
      const names = namesFor(s);
      s.playerIds.forEach((id, i) => {
        const row = tally.get(id) ?? { playerId: id, fallbackName: "", matches: 0, wins: 0 };
        if (!row.fallbackName && names[i]) row.fallbackName = names[i];
        row.matches += 1;
        if (s.isWinner) row.wins += 1;
        tally.set(id, row);
      });
    });
  }
  const mostMatches = topWithTies(Array.from(tally.values()).filter((r) => r.matches >= 2), (r) => r.matches, 3, 5).sort(
    (a, b) => b.matches - a.matches || b.wins - a.wins || a.fallbackName.localeCompare(b.fallbackName),
  );

  // Longest match by trusted start/end times (lib/matchStats).
  const timed = played
    .map((v) => ({ v, min: matchFacts(v).durationMin }))
    .filter((x): x is { v: MatchView; min: number } => x.min != null);
  const longestMatches = topWithTies(timed, (x) => x.min, 1, 3).map(({ v, min }) => ({
    matchId: v.id,
    tournamentId: v.tournamentId,
    tournamentName: nameOf(v.tournamentId),
    sides: [side(v.sides[0]), side(v.sides[1])] as [ReviewSide, ReviewSide],
    winner: (v.sides[0].isWinner ? 0 : 1) as 0 | 1,
    detail: [v.categoryLabel, v.roundName, scoreText(v)].filter(Boolean).join(" · "),
    value: min,
  }));

  const upsets = upsetsFrom(played, nameOf);
  const climbers = yearClimbers(input.rankChanges ?? [], Array.from(shown));
  const albumNames = [
    ...tournaments.map((t) => t.name),
    ...(input.archive ?? []).map((a) => a.galleryFolder ?? "").filter(Boolean),
  ];
  const photos = photosForYear(input.gallery ?? [], year, albumNames);

  return {
    year,
    headline: { tournaments: tournaments.length, matches: played.length, players: people.size, games, points },
    tournaments,
    champions,
    upsets,
    climbers,
    mostMatches,
    longestMatches,
    photos,
    empty: tournaments.length === 0 && photos.length === 0,
  };
}
