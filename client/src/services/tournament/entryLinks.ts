/**
 * Linking typed-in entries to app accounts (migration 20261206130000).
 * Organisers link (or approve a player's "This is me" claim); the database
 * also fills in the matching draw slots, so a hand-entered draw is untouched.
 */
import { supabase } from "@/lib/supabase";
import type { Member } from "@/lib/entryLinking";

export interface EntryClaim {
  id: string;
  tournament_id: string;
  participant_id: string;
  player_id: string;
  role: "player" | "partner";
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

const rpc = (fn: string, args: Record<string, unknown>) => supabase.rpc(fn as never, args as never);

export async function linkEntry(args: { participantId: string; playerId?: string | null; partnerId?: string | null; claimId?: string | null }): Promise<{ slots: number }> {
  const { data, error } = await rpc("link_tournament_entry", {
    p_participant_id: args.participantId,
    p_player_id: args.playerId ?? null,
    p_partner_id: args.partnerId ?? null,
    p_claim_id: args.claimId ?? null,
  });
  if (error) throw error;
  return (data ?? { slots: 0 }) as { slots: number };
}

export async function claimEntry(participantId: string, playerId: string, role: "player" | "partner"): Promise<{ already?: boolean }> {
  const { data, error } = await rpc("claim_tournament_entry", { p_participant_id: participantId, p_player_id: playerId, p_role: role });
  if (error) throw error;
  return (data ?? {}) as { already?: boolean };
}

export async function rejectClaim(claimId: string): Promise<void> {
  const { error } = await rpc("reject_tournament_entry_claim", { p_claim_id: claimId });
  if (error) throw error;
}

/** Pending claims of a tournament (managers), or the caller's own (players). Empty before the migration. */
export async function fetchEntryClaims(tournamentId: string): Promise<EntryClaim[]> {
  try {
    const { data, error } = await supabase
      .from("tournament_entry_claims" as never)
      .select("id, tournament_id, participant_id, player_id, role, status, created_at")
      .eq("tournament_id", tournamentId)
      .eq("status", "pending")
      .order("created_at", { ascending: true });
    if (error) return [];
    return (data ?? []) as unknown as EntryClaim[];
  } catch {
    return [];
  }
}

/** Members an entry can be linked to: real accounts, not guest records. */
export async function fetchLinkableMembers(): Promise<Member[]> {
  const { data, error } = await supabase
    .from("players")
    .select("id, full_name")
    .is("deleted_at", null)
    .eq("is_guest", false)
    .order("full_name");
  if (error) throw error;
  return (data ?? []) as Member[];
}
