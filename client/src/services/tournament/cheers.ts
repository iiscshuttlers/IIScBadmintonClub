import { supabase } from "@/lib/supabase";
import { countsFromRow, parseCheerAnswer, type CheerAnswer, type CheerKind, type CheerSide, type MatchCheerCounts } from "@/lib/cheers";

/**
 * Live cheers (migration 20261222150000). Counts are one aggregate row per
 * match in tournament_match_cheers (public read, in the realtime
 * publication); cheering goes through public.cheer_tournament_match, which
 * enforces the limits. Both are newer than the generated types, so they're
 * called untyped; before the migration is applied the readers report
 * `available: false` and the UI hides cheers.
 */

type DbError = { message: string; code?: string };
type Result<T> = PromiseLike<{ data: T; error: DbError | null }>;
interface Filter<T> extends Result<T> {
  eq: (column: string, value: string) => Filter<T>;
  maybeSingle: () => Result<unknown>;
}
const untyped = supabase as unknown as {
  from: (table: string) => {
    select: (columns: string) => Filter<unknown[] | null>;
    update: (patch: Record<string, unknown>) => {
      eq: (column: string, value: string) => { select: (columns: string) => Result<unknown[] | null> };
    };
  };
  rpc: (fn: string, args: Record<string, unknown>) => Result<unknown>;
};
// Keep `this` bound: a detached rpc loses the client.
const rpc = untyped.rpc.bind(supabase);

/** "This table, column or function isn't there yet" (migration not applied). */
export function isMissingRelation(error: DbError | null | undefined): boolean {
  return !!error && ["PGRST202", "PGRST204", "PGRST205", "42P01", "42883", "42703"].includes(error.code ?? "");
}

const COLUMNS = "match_id, tournament_id, side1_clap, side1_fire, side2_clap, side2_fire";

export interface MatchCheersResult {
  available: boolean;
  counts: MatchCheerCounts;
}

export async function fetchMatchCheers(matchId: string): Promise<MatchCheersResult> {
  const { data, error } = await untyped
    .from("tournament_match_cheers")
    .select(COLUMNS)
    .eq("match_id", matchId)
    .maybeSingle();
  if (isMissingRelation(error)) return { available: false, counts: countsFromRow(null) };
  if (error) throw new Error(error.message);
  return { available: true, counts: countsFromRow(data as Record<string, unknown> | null) };
}

export interface TournamentCheerRow {
  match_id: string;
  counts: MatchCheerCounts;
}

/** Every match's counts in a tournament, as a plain array (persisted cache). */
export async function fetchTournamentCheers(tournamentId: string): Promise<{ available: boolean; rows: TournamentCheerRow[] }> {
  const { data, error } = await untyped
    .from("tournament_match_cheers")
    .select(COLUMNS)
    .eq("tournament_id", tournamentId);
  if (isMissingRelation(error)) return { available: false, rows: [] };
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return { available: true, rows: rows.map((r) => ({ match_id: String(r.match_id), counts: countsFromRow(r) })) };
}

export async function sendCheer(matchId: string, side: CheerSide, kind: CheerKind): Promise<CheerAnswer> {
  const { data, error } = await rpc("cheer_tournament_match", { p_match_id: matchId, p_side: side, p_kind: kind });
  if (error) throw new Error(error.message);
  return parseCheerAnswer(data);
}

/**
 * The organisers' switch (tournaments.cheers_enabled, default on). `null`
 * when the column isn't there yet: the setting is hidden then.
 */
export async function fetchCheersEnabled(tournamentId: string): Promise<boolean | null> {
  const { data, error } = await untyped
    .from("tournaments")
    .select("cheers_enabled")
    .eq("id", tournamentId)
    .maybeSingle();
  if (isMissingRelation(error)) return null;
  if (error) throw new Error(error.message);
  const row = data as { cheers_enabled?: boolean | null } | null;
  return row?.cheers_enabled !== false;
}

export async function setCheersEnabled(tournamentId: string, enabled: boolean): Promise<void> {
  const { data, error } = await untyped
    .from("tournaments")
    .update({ cheers_enabled: enabled })
    .eq("id", tournamentId)
    .select("id");
  if (error) throw new Error(error.message);
  // RLS hides rows you can't change: nothing updated means no permission.
  if (!Array.isArray(data) || data.length === 0) throw new Error("Only this tournament's organisers can change this");
}

/**
 * Realtime on the aggregate rows of one match or one tournament. Each call
 * gets a fresh topic (a reused topic can't take new callbacks) and its own
 * channel, so a database without the migration fails only this channel.
 * Returns the cleanup.
 */
let channelRun = 0;
export function subscribeToCheers(
  filter: { matchId: string } | { tournamentId: string },
  onRow: (row: { match_id: string; counts: MatchCheerCounts }) => void,
): () => void {
  const run = ++channelRun;
  const expr = "matchId" in filter ? `match_id=eq.${filter.matchId}` : `tournament_id=eq.${filter.tournamentId}`;
  const channel = supabase
    .channel(`match-cheers:${expr}:${run}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "tournament_match_cheers", filter: expr },
      (payload) => {
        const row = (payload.new ?? null) as Record<string, unknown> | null;
        if (!row || !row.match_id) return;
        onRow({ match_id: String(row.match_id), counts: countsFromRow(row) });
      },
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
