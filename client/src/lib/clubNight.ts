/**
 * Club Night: a quick tournament on a regular playing evening. Players join
 * in the app at the venue (in-app registration), the organiser pairs anyone
 * who came alone for doubles, and the knockout draw is made on the spot.
 *
 * Pure helpers only (no React, no Supabase), so the pairing and the draw are
 * tested in clubNight.test.ts. The page is pages/ClubNightPage.tsx.
 */
import { generateSingleElimBracket, type BracketParticipant, type TournamentMatchInsert } from "@/lib/bracketGenerator";
import { isDoublesCategory } from "@/lib/registration/partners";
import { currentYearIST, formatDate, todayIST, type DateInput } from "@/lib/dates";

export const CLUB_NIGHT_CATEGORIES = ["MS", "WS", "MD", "WD", "XD"] as const;
export const DEFAULT_CLUB_NIGHT_CATEGORIES: string[] = ["MS"];

export const CLUB_NIGHT_CATEGORY_LABELS: Record<string, string> = {
  MS: "Men's Singles",
  WS: "Women's Singles",
  MD: "Men's Doubles",
  WD: "Women's Doubles",
  XD: "Mixed Doubles",
};

/** "Club Night · Tue, 15 Dec 2026" (IST). */
export function defaultClubNightName(now: DateInput = new Date()): string {
  return `Club Night · ${formatDate(todayIST(now), { weekday: "short" })}`;
}

/** The chosen categories in the usual MS, WS, MD, WD, XD order; MS when none. */
export function orderClubNightCategories(chosen: readonly string[]): string[] {
  const known = CLUB_NIGHT_CATEGORIES.filter((c) => chosen.includes(c));
  const other = chosen.filter((c) => !(CLUB_NIGHT_CATEGORIES as readonly string[]).includes(c));
  const all = [...known, ...other];
  return all.length ? all : [...DEFAULT_CLUB_NIGHT_CATEGORIES];
}

export interface ClubNightForm {
  name: string;
  venue: string;
  categories: string[];
  /** Only club admins may make a tournament count for ratings. */
  countsForElo: boolean;
}

/**
 * The tournaments row for a new Club Night: today, an open event taking
 * in-app entries now. It starts as "upcoming" (players see it and can join);
 * the server's go-live gate needs a draw before "active", so the console
 * moves it to Live right after the draw.
 */
export function clubNightTournamentRow(form: ClubNightForm, ctx: { userId: string; isAdmin: boolean; now?: DateInput }) {
  const today = todayIST(ctx.now ?? new Date());
  return {
    name: form.name.trim() || defaultClubNightName(ctx.now ?? new Date()),
    venue: form.venue.trim(),
    start_date: today,
    end_date: today,
    tournament_type: "open",
    bracket_format: "single_elimination",
    format_family: "OPEN_EVENT" as const,
    status: "upcoming",
    created_by: ctx.userId,
    year: currentYearIST(ctx.now ?? new Date()),
    categories: orderClubNightCategories(form.categories),
    description: "Club Night: join in the app at the venue. The draw is made on the spot.",
    counts_for_elo: ctx.isAdmin ? form.countsForElo : false,
    require_app_registration: true,
    show_participants: true,
    club_night: true,
  };
}

/**
 * A PostgREST/Postgres error that means the database doesn't have this yet
 * (migration not applied): unknown column, function or table.
 */
export function isNotAvailableYet(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (["PGRST202", "PGRST204", "42703", "42P01", "42883"].includes(err.code ?? "")) return true;
  return /could not find the .* (column|function)|column .* does not exist|relation .* does not exist/i.test(err.message ?? "");
}

// ── Entries ──────────────────────────────────────────────────────────────────

/** The entry fields Club Night needs (EntryRowData fits). */
export interface ClubNightEntry {
  id: string;
  category: string;
  player_id: string | null;
  partner_id: string | null;
  display_name: string | null;
  seed?: number | null;
  created_at?: string | null;
  looking_for_partner?: boolean | null;
  player?: { full_name: string | null; gender?: string | null } | null;
  partner?: { full_name: string | null; gender?: string | null } | null;
}

/** "Asha & Ravi", or the stored display name. */
export function entryName(e: ClubNightEntry): string {
  const names = [e.player?.full_name, e.partner?.full_name].filter((n): n is string => !!n && !!n.trim());
  if (names.length === (e.partner_id ? 2 : 1)) return names.join(" & ");
  return (e.display_name ?? "").trim() || names.join(" & ") || "Entry";
}

/** A doubles entry with nobody alongside (joined alone). */
export function isSoloDoublesEntry(e: ClubNightEntry): boolean {
  return isDoublesCategory(e.category) && !e.partner_id && !(e.display_name ?? "").includes("&");
}

export function entriesByCategory<T extends ClubNightEntry>(entries: readonly T[], categories: readonly string[]): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const c of categories) out[c] = [];
  for (const e of entries) (out[e.category] ??= []).push(e);
  for (const c of Object.keys(out)) {
    out[c].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
  }
  return out;
}

export type Rng = () => number;

/** Fisher–Yates shuffle into a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Small seeded generator for repeatable shuffles (tests, "shuffle again"). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function genderOf(g: string | null | undefined): "M" | "F" | null {
  const v = (g ?? "").trim().toUpperCase();
  if (v === "M" || v === "MALE" || v === "MAN" || v === "BOY") return "M";
  if (v === "F" || v === "FEMALE" || v === "WOMAN" || v === "GIRL") return "F";
  return null;
}

export interface SoloPair<T> {
  a: T;
  b: T;
}

export interface SoloPairing<T> {
  pairs: SoloPair<T>[];
  /** Nobody left to pair with (an odd number, or Mixed with too few of one gender). */
  leftover: T[];
}

/**
 * Random pairs for the players who joined a doubles category alone. Mixed
 * doubles pairs a man with a woman; players whose gender isn't on their
 * profile fill whichever side is short. The organiser confirms before
 * anything is saved.
 */
export function pairSolos<T extends ClubNightEntry>(solos: readonly T[], category: string, rng: Rng = Math.random): SoloPairing<T> {
  const list = solos.filter((s) => !!s.player_id);
  if (category.toUpperCase() !== "XD") {
    const order = shuffle(list, rng);
    const pairs: SoloPair<T>[] = [];
    for (let i = 0; i + 1 < order.length; i += 2) pairs.push({ a: order[i], b: order[i + 1] });
    return { pairs, leftover: order.length % 2 ? [order[order.length - 1]] : [] };
  }
  const men = shuffle(list.filter((s) => genderOf(s.player?.gender) === "M"), rng);
  const women = shuffle(list.filter((s) => genderOf(s.player?.gender) === "F"), rng);
  const unknown = shuffle(list.filter((s) => genderOf(s.player?.gender) === null), rng);
  const pairs: SoloPair<T>[] = [];
  while (men.length && women.length) pairs.push({ a: men.shift()!, b: women.shift()! });
  const rest = men.length ? men : women;
  while (rest.length && unknown.length) pairs.push({ a: rest.shift()!, b: unknown.shift()! });
  while (unknown.length >= 2) pairs.push({ a: unknown.shift()!, b: unknown.shift()! });
  return { pairs, leftover: [...rest, ...unknown] };
}

// ── Draw ─────────────────────────────────────────────────────────────────────

export type ClubNightCategoryState =
  | { kind: "drawn"; entries: number }
  | { kind: "too_few"; entries: number }
  | { kind: "needs_pairs"; entries: number; solos: number }
  | { kind: "ready"; entries: number };

/** Can this category be drawn now? */
export function categoryState(entries: readonly ClubNightEntry[], drawn: boolean): ClubNightCategoryState {
  const n = entries.length;
  if (drawn) return { kind: "drawn", entries: n };
  const solos = entries.filter(isSoloDoublesEntry).length;
  if (solos > 0) return { kind: "needs_pairs", entries: n, solos };
  if (n < 2) return { kind: "too_few", entries: n };
  return { kind: "ready", entries: n };
}

export function categoryStateText(s: ClubNightCategoryState, doubles: boolean): string {
  const unit = (n: number) => (doubles ? `${n} pair${n === 1 ? "" : "s"}` : `${n} player${n === 1 ? "" : "s"}`);
  switch (s.kind) {
    case "drawn":
      return "Draw made";
    case "too_few":
      return s.entries === 0 ? "Nobody yet" : `${unit(s.entries)}: needs one more`;
    case "needs_pairs":
      return `${s.solos} without a partner`;
    case "ready":
      return `${unit(s.entries)}: ready`;
  }
}

/**
 * Bracket entries for a random draw: the entries are shuffled and seeded in
 * that order, so the standard placement spreads them and byes fall at random.
 */
export function clubNightParticipants(entries: readonly ClubNightEntry[], rng: Rng = Math.random): BracketParticipant[] {
  return shuffle(entries, rng).map((e, i) => ({
    playerId: e.player_id,
    partnerId: e.partner_id,
    displayName: entryName(e),
    seed: i + 1,
    entryRound: null,
    refId: e.id,
  }));
}

/** tournament_matches rows for one category's random knockout draw (none below 2 entries). */
export function clubNightDrawRows(
  entries: readonly ClubNightEntry[],
  category: string,
  tournamentId: string,
  rng: Rng = Math.random,
): TournamentMatchInsert[] {
  if (entries.length < 2) return [];
  return generateSingleElimBracket(clubNightParticipants(entries, rng), category, tournamentId, false, false);
}
