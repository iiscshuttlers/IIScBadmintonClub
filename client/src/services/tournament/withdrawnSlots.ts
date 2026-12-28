import { supabase } from "@/lib/supabase";
import { registrationError } from "@/services/tournament/registrationEntries";

/**
 * Fill a withdrawn slot from the waitlist (migration 20261222130000).
 *
 *   withdrawn_slot_options  open withdrawal requests, whether each slot can be
 *                           filled, and the category's waitlist (oldest first);
 *   fill_withdrawn_slot     the waitlisted entry takes the slot (one atomic
 *                           call: entry row, draw rows, waitlist, request,
 *                           event log, alerts).
 * Managers only. Called untyped (newer than the generated types); until the
 * migration is applied the options read reports `available: false` and the
 * organiser sees nothing new.
 */

type ApiError = { message: string; code?: string };
const untyped = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: ApiError | null }>;
};

const NOT_THERE = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42703"]);

export type SlotBlock = "first_match_started" | "not_in_draw" | "no_draw" | "entry_gone";

export interface WaitlistCandidate {
  id: string;
  player_id: string;
  partner_id: string | null;
  name: string;
  has_partner: boolean;
  joined_at: string;
}

export interface WithdrawnSlot {
  request_id: string;
  category: string;
  participant_id: string | null;
  seed: number | null;
  entry_name: string | null;
  blocked: SlotBlock | null;
  /** Oldest first. */
  waitlist: WaitlistCandidate[];
}

export async function fetchWithdrawnSlotOptions(tournamentId: string): Promise<{ available: boolean; slots: WithdrawnSlot[] }> {
  const { data, error } = await untyped.rpc("withdrawn_slot_options", { p_tournament_id: tournamentId });
  if (error && error.code && NOT_THERE.has(error.code)) return { available: false, slots: [] };
  if (error) throw registrationError(error);
  return { available: true, slots: Array.isArray(data) ? (data as WithdrawnSlot[]) : [] };
}

export type FillResult =
  | { status: "replaced"; participant_id: string; name: string; matches_updated: number }
  | { status: "refused"; reason: string };

export async function fillWithdrawnSlot(requestId: string, waitlistId: string): Promise<FillResult> {
  const { data, error } = await untyped.rpc("fill_withdrawn_slot", { p_request_id: requestId, p_waitlist_id: waitlistId });
  if (error && error.code && NOT_THERE.has(error.code)) return { status: "refused", reason: "not_available" };
  if (error) throw registrationError(error);
  return (data as FillResult) ?? { status: "refused", reason: "unknown" };
}

const REFUSALS: Record<string, string> = {
  not_available: "Filling from the waitlist isn't switched on yet (a database update is pending).",
  not_found: "That withdrawal request can't be found.",
  request_closed: "That withdrawal request was already dealt with.",
  entry_gone: "The withdrawn entry is no longer in the list.",
  no_draw: "There's no draw yet: remove the entry and the waitlist moves up by itself.",
  not_in_draw: "That entry isn't in the draw.",
  first_match_started: "Their first match has started or is decided, so the slot can't be filled.",
  waitlist_gone: "That entry is no longer on the waitlist.",
  already_entered: "That player is already entered in this category.",
};

export function fillRefusalText(reason: string | null | undefined): string {
  return REFUSALS[reason ?? ""] ?? "The slot couldn't be filled.";
}
