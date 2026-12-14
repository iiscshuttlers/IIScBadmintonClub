/**
 * Umpire / referee sign-up (tournament_official_volunteers, migration
 * 20261215180000 §7). A member offers to help a tournament that isn't a
 * draft or finished; while the offer is pending they can edit or withdraw it.
 * The tournament's managers read every offer and accept or decline it.
 * Server triggers tell the organisers about a new offer and the volunteer
 * about a declined one; accepting adds a tournament_officials row, whose own
 * trigger tells the new official.
 *
 * The table is newer than the generated types, so it is used untyped. Until
 * the migration is applied PostgREST answers 42P01 / PGRST205 ("no such
 * table"); readers then report `available: false` and the screens hide it.
 */
import { supabase } from "@/lib/supabase";
import type { TablesInsert } from "@/lib/supabase-types-auto";
import { isNotAvailable } from "./rota";

export type VolunteerRole = "UMPIRE" | "REFEREE";
export type VolunteerStatus = "pending" | "accepted" | "declined";

export interface VolunteerOffer {
  id: string;
  tournament_id: string;
  player_id: string;
  role: VolunteerRole;
  availability: string | null;
  note: string | null;
  status: VolunteerStatus;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  /** Managers' list only. */
  player?: { id: string; full_name: string | null; avatar_url: string | null } | null;
}

type DbError = { message: string; code?: string };
type Result<T> = PromiseLike<{ data: T | null; error: DbError | null }>;
interface Query<T> extends Result<T> {
  select: (cols: string) => Query<T>;
  eq: (col: string, value: unknown) => Query<T>;
  order: (col: string, opts?: { ascending?: boolean }) => Query<T>;
  insert: (row: Record<string, unknown>) => Query<T>;
  update: (patch: Record<string, unknown>) => Query<T>;
  delete: () => Query<T>;
  single: () => Result<T>;
  maybeSingle: () => Result<T>;
}
const untyped = supabase as unknown as { from: <T = unknown>(table: string) => Query<T> };

const TABLE = "tournament_official_volunteers";
const COLUMNS = "id, tournament_id, player_id, role, availability, note, status, created_at, decided_at, decided_by";

function errorText(error: DbError): string {
  if (error.code === "23505") return "You've already offered to help with this tournament";
  if (error.code === "42501" || /row-level security/i.test(error.message)) {
    return "This tournament isn't taking offers right now";
  }
  if (error.code === "PGRST116") return "That offer can't be changed any more";
  return error.message;
}

/** The member's own offer for a tournament (null: none yet). */
export async function fetchMyVolunteerOffer(
  tournamentId: string,
  playerId: string,
): Promise<{ available: boolean; offer: VolunteerOffer | null }> {
  const { data, error } = await untyped
    .from<VolunteerOffer>(TABLE)
    .select(COLUMNS)
    .eq("tournament_id", tournamentId)
    .eq("player_id", playerId)
    .maybeSingle();
  if (isNotAvailable(error)) return { available: false, offer: null };
  if (error) throw new Error(errorText(error));
  return { available: true, offer: data ?? null };
}

/** Every offer for a tournament, newest first (managers only, by RLS). */
export async function fetchTournamentVolunteerOffers(
  tournamentId: string,
): Promise<{ available: boolean; offers: VolunteerOffer[] }> {
  const { data, error } = await untyped
    .from<VolunteerOffer[]>(TABLE)
    .select(`${COLUMNS}, player:players(id, full_name, avatar_url)`)
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: false });
  if (isNotAvailable(error)) return { available: false, offers: [] };
  if (error) throw new Error(errorText(error));
  return { available: true, offers: data ?? [] };
}

export interface VolunteerInput {
  role: VolunteerRole;
  availability: string | null;
  note: string | null;
}

export async function offerToOfficiate(tournamentId: string, playerId: string, input: VolunteerInput): Promise<VolunteerOffer> {
  const { data, error } = await untyped
    .from<VolunteerOffer>(TABLE)
    .insert({ tournament_id: tournamentId, player_id: playerId, status: "pending", ...input })
    .select(COLUMNS)
    .single();
  if (error) throw new Error(errorText(error));
  return data as VolunteerOffer;
}

/** Edit a pending offer (RLS refuses once it is decided). */
export async function updateVolunteerOffer(id: string, input: VolunteerInput): Promise<VolunteerOffer> {
  const { data, error } = await untyped
    .from<VolunteerOffer>(TABLE)
    .update({ ...input })
    .eq("id", id)
    .eq("status", "pending")
    .select(COLUMNS)
    .single();
  if (error) throw new Error(errorText(error));
  return data as VolunteerOffer;
}

export async function withdrawVolunteerOffer(id: string): Promise<void> {
  const { error } = await untyped.from(TABLE).delete().eq("id", id);
  if (error) throw new Error(errorText(error));
}

/**
 * Accept: add them as an official in the role they offered (already holding
 * it is fine), then mark the offer accepted. The official-added trigger
 * sends them the notification.
 */
export async function acceptVolunteerOffer(offer: VolunteerOffer, deciderId: string | null): Promise<void> {
  const row = {
    tournament_id: offer.tournament_id,
    user_id: offer.player_id,
    role: offer.role,
    assigned_by: deciderId,
  };
  const { error: addError } = await supabase.from("tournament_officials").insert(row as TablesInsert<"tournament_officials">);
  if (addError && addError.code !== "23505") throw new Error(addError.message);
  await decide(offer.id, "accepted", deciderId);
}

/** Decline: the server tells them "thanks, enough officials this time". */
export async function declineVolunteerOffer(offer: VolunteerOffer, deciderId: string | null): Promise<void> {
  await decide(offer.id, "declined", deciderId);
}

async function decide(id: string, status: Exclude<VolunteerStatus, "pending">, deciderId: string | null): Promise<void> {
  const { error } = await untyped
    .from(TABLE)
    .update({ status, decided_at: new Date().toISOString(), decided_by: deciderId })
    .eq("id", id);
  if (error) throw new Error(errorText(error));
}
