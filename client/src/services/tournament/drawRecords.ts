import { supabase } from "@/lib/supabase";
import { fairShuffle, parseDrawNumber, type DrawRecord } from "@/lib/fairDraw";

/**
 * Draws anyone can check (migration 20261222120000_checkable_draws.sql).
 *
 *   start_random_draw  logs the unseeded entries, then makes the draw number;
 *   save_random_draw   takes the shuffled order (the server re-runs the
 *                      shuffle and refuses any other order) and writes seeds;
 *   tournament_draw_records  public log, one row per attempt.
 *
 * Newer than the generated types, so called untyped. Until the migration is
 * applied PostgREST answers "no such table / function": readers report
 * `available: false` and the UI hides the feature.
 */

type ApiError = { message: string; code?: string };
interface Query {
  select: (cols: string) => Query;
  eq: (col: string, value: unknown) => Query;
  order: (col: string, opts?: { ascending?: boolean }) => PromiseLike<{ data: unknown; error: ApiError | null }> & Query;
}
const untyped = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: ApiError | null }>;
  from: (table: string) => Query;
};

/** PostgREST / Postgres codes for "not applied yet". */
const NOT_THERE = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42703"]);
export const isNotApplied = (e: ApiError | null | undefined): boolean => !!e?.code && NOT_THERE.has(e.code);

const COLUMNS =
  "id, tournament_id, category, attempt, algorithm, draw_number, entries, positions, fixed_seeds, result, created_by_name, created_at, saved_at";

export const drawRecordsKey = (tournamentId: string) => ["draw-records", tournamentId] as const;

export interface DrawRecordsState {
  available: boolean;
  records: DrawRecord[];
}

/** Every logged draw of a tournament (public; works signed out). */
export async function fetchDrawRecords(tournamentId: string): Promise<DrawRecordsState> {
  const { data, error } = await untyped
    .from("tournament_draw_records")
    .select(COLUMNS)
    .eq("tournament_id", tournamentId)
    .order("category")
    .order("attempt");
  if (isNotApplied(error)) return { available: false, records: [] };
  if (error) throw new Error(error.message);
  return { available: true, records: Array.isArray(data) ? (data as DrawRecord[]) : [] };
}

export interface CurrentEntry {
  id: string;
  category: string;
  seed: number | null;
  display_name: string | null;
}

/**
 * What "Check the draw" compares against: today's entries (seed and name) and
 * which categories have a bracket. Plain arrays (the query cache is persisted).
 */
export async function fetchDrawCheckContext(tournamentId: string): Promise<{ entries: CurrentEntry[]; drawnCategories: string[] }> {
  const [entries, matches] = await Promise.all([
    untyped.from("tournament_participants").select("id, category, seed, display_name").eq("tournament_id", tournamentId).order("seed"),
    untyped.from("tournament_matches").select("category").eq("tournament_id", tournamentId).order("category"),
  ]);
  if (entries.error) throw new Error(entries.error.message);
  if (matches.error) throw new Error(matches.error.message);
  const cats = (Array.isArray(matches.data) ? (matches.data as { category: string | null }[]) : [])
    .map((m) => (m.category ?? "").trim().toUpperCase())
    .filter(Boolean);
  return {
    entries: Array.isArray(entries.data) ? (entries.data as CurrentEntry[]) : [],
    drawnCategories: [...new Set(cats)],
  };
}

export type DrawRefusal = { status: "refused"; reason: string };

export interface StartedDraw {
  status: "started";
  id: string;
  attempt: number;
  algorithm: string;
  draw_number: number | string;
  entries: { id: string; name: string }[];
  positions: number[];
  fixed_seeds: number;
}

export interface DrawOutcome {
  status: "saved";
  attempt: number;
  drawNumber: number;
  /** The category already had bracket rows: they need making again. */
  hasDraw: boolean;
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await untyped.rpc(fn, args);
  if (isNotApplied(error)) return { status: "refused", reason: "not_available" } as T;
  if (error) throw new Error(error.message.replace(/^draw_forbidden:\s*/, "Only the tournament's organisers can do that: "));
  return data as T;
}

/**
 * The whole organiser action: log the list and get a number, shuffle with
 * it, save. A start that is never saved stays in the log as "not saved".
 */
export async function runRandomDraw(tournamentId: string, category: string, entryIds: string[]): Promise<DrawOutcome | DrawRefusal> {
  const started = await call<StartedDraw | DrawRefusal>("start_random_draw", {
    p_tournament_id: tournamentId,
    p_category: category,
    p_entry_ids: entryIds,
  });
  if (!started || started.status !== "started") return (started as DrawRefusal) ?? { status: "refused", reason: "unknown" };
  const n = parseDrawNumber(started.draw_number);
  if (n == null) return { status: "refused", reason: "bad_number" };
  const order = fairShuffle(started.entries.map((e) => e.id), n);
  const saved = await call<{ status: "saved"; attempt: number; has_draw?: boolean } | DrawRefusal>("save_random_draw", {
    p_draw_id: started.id,
    p_order: order,
  });
  if (!saved || saved.status !== "saved") return (saved as DrawRefusal) ?? { status: "refused", reason: "unknown" };
  return { status: "saved", attempt: saved.attempt, drawNumber: n, hasDraw: !!saved.has_draw };
}

const REFUSALS: Record<string, string> = {
  not_available: "Random draws aren't switched on yet (a database update is pending).",
  not_found: "That tournament can't be found.",
  team_event: "Team events are drawn in pools, not here.",
  draw_started: "A match in this category has been played, so the draw can't change now.",
  too_few: "There must be at least two unseeded entries to draw.",
  entries_changed: "The entries changed while drawing. Reload and try again.",
  seeds_missing: "Every entry needs a seed number first: press Save Seeds, then draw.",
  seeds_repeated: "Two entries share a seed number. Give each its own number and Save Seeds first.",
  not_the_draw: "The saved order didn't match the draw number, so nothing was saved.",
  superseded: "A newer draw was started for this category. Reload and try again.",
  already_saved: "This draw was already saved.",
  bad_number: "The server sent a draw number this app can't read. Update the app and try again.",
};

export function drawRefusalText(reason: string | null | undefined): string {
  return REFUSALS[reason ?? ""] ?? "The draw couldn't be made.";
}
