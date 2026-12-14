/**
 * Umpire rota: umpire_assignments rows that carry a tournament, a court and a
 * time window (migration 20261215180000 §6). Anyone may read them; the
 * tournament's managers (admins, the creator, ORGANIZER officials) add, edit
 * and remove them, and a server trigger tells the official about each slot.
 *
 * tournament_id / court / note are newer than the generated types, so the
 * table is used untyped. Until the migration is applied PostgREST answers
 * 42703 / PGRST204 ("no such column"); readers then report
 * `available: false` and the screens hide the rota instead of failing.
 */
import { supabase } from "@/lib/supabase";
import type { RotaSlot } from "@/lib/umpireRota";

type DbError = { message: string; code?: string };
type Result<T> = PromiseLike<{ data: T | null; error: DbError | null }>;

interface Query<T> extends Result<T> {
  select: (cols: string) => Query<T>;
  eq: (col: string, value: unknown) => Query<T>;
  in: (col: string, values: readonly unknown[]) => Query<T>;
  gte: (col: string, value: unknown) => Query<T>;
  not: (col: string, op: string, value: unknown) => Query<T>;
  order: (col: string, opts?: { ascending?: boolean }) => Query<T>;
  limit: (n: number) => Query<T>;
  insert: (row: Record<string, unknown>) => Query<T>;
  update: (patch: Record<string, unknown>) => Query<T>;
  delete: () => Query<T>;
  single: () => Result<T>;
}

const untyped = supabase as unknown as { from: <T = unknown>(table: string) => Query<T> };

/** Codes for "this column / table isn't there yet" (migration not applied). */
export function isNotAvailable(error: DbError | null | undefined): boolean {
  return !!error && ["42703", "42P01", "PGRST204", "PGRST205"].includes(error.code ?? "");
}

const SLOT_COLUMNS = "id, tournament_id, user_id, court, start_time, end_time, note";

export interface RotaState {
  available: boolean;
  slots: RotaSlot[];
}

/** A tournament's rota, by start time. */
export async function fetchTournamentRota(tournamentId: string): Promise<RotaState> {
  const { data, error } = await untyped
    .from<RotaSlot[]>("umpire_assignments")
    .select(SLOT_COLUMNS)
    .eq("tournament_id", tournamentId)
    .order("start_time", { ascending: true });
  if (isNotAvailable(error)) return { available: false, slots: [] };
  if (error) throw new Error(error.message);
  return { available: true, slots: data ?? [] };
}

export interface MyRotaSlot extends RotaSlot {
  tournament_name: string | null;
}

export interface MyRotaState {
  available: boolean;
  slots: MyRotaSlot[];
}

/**
 * The signed-in official's rota slots that haven't ended, with the
 * tournament's name. `userIds`: the auth id and the player id (the same
 * person; older rows may hold either).
 */
export async function fetchMyRotaSlots(userIds: readonly string[], nowIso: string): Promise<MyRotaState> {
  if (userIds.length === 0) return { available: true, slots: [] };
  const { data, error } = await untyped
    .from<RotaSlot[]>("umpire_assignments")
    .select(SLOT_COLUMNS)
    .in("user_id", userIds)
    .not("tournament_id", "is", null)
    .gte("end_time", nowIso)
    .order("start_time", { ascending: true })
    .limit(50);
  if (isNotAvailable(error)) return { available: false, slots: [] };
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const tids = [...new Set(rows.map((r) => r.tournament_id).filter((t): t is string => !!t))];
  const names: Record<string, string> = {};
  if (tids.length > 0) {
    const { data: ts } = await supabase.from("tournaments").select("id, name").in("id", tids);
    for (const t of ts ?? []) names[t.id] = t.name;
  }
  return {
    available: true,
    slots: rows.map((r) => ({ ...r, tournament_name: r.tournament_id ? names[r.tournament_id] ?? null : null })),
  };
}

export interface RotaSlotInput {
  user_id: string;
  court: string | null;
  start_time: string;
  end_time: string;
  note: string | null;
}

export async function createRotaSlot(tournamentId: string, input: RotaSlotInput, createdBy: string | null): Promise<RotaSlot> {
  const { data, error } = await untyped
    .from<RotaSlot>("umpire_assignments")
    .insert({ ...input, tournament_id: tournamentId, created_by: createdBy })
    .select(SLOT_COLUMNS)
    .single();
  if (error) throw new Error(rotaErrorText(error));
  return data as RotaSlot;
}

export async function updateRotaSlot(id: string, input: RotaSlotInput): Promise<RotaSlot> {
  const { data, error } = await untyped
    .from<RotaSlot>("umpire_assignments")
    .update({ ...input })
    .eq("id", id)
    .select(SLOT_COLUMNS)
    .single();
  if (error) throw new Error(rotaErrorText(error));
  return data as RotaSlot;
}

export async function deleteRotaSlot(id: string): Promise<void> {
  const { error } = await untyped.from("umpire_assignments").delete().eq("id", id);
  if (error) throw new Error(rotaErrorText(error));
}

function rotaErrorText(error: DbError): string {
  if (error.code === "42501" || /row-level security/i.test(error.message)) {
    return "Only this tournament's organisers can change the rota";
  }
  if (error.code === "PGRST116") return "That slot is gone or you can't change it";
  return error.message;
}

/** Court numbers used by a tournament's matches (raw; group with courtOptions). */
export async function fetchTournamentCourtNumbers(tournamentId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("tournament_matches")
    .select("court_number")
    .eq("tournament_id", tournamentId)
    .not("court_number", "is", null);
  if (error) return [];
  return (data ?? []).map((r) => r.court_number).filter((c): c is string => !!c);
}
