/**
 * "Tell me when entries open" (migration 20261222110000). Signed-in members
 * only; the server checks the tournament's entries are still waiting to open.
 * A cron job sends the alerts (see notify_entries_open).
 *
 * Called untyped (newer than the generated types); until the migration is
 * applied the state reads as `available: false` and the toggle hides.
 */
import { supabase } from "@/lib/supabase";
import { EMPTY_ENTRY_ALERT, parseEntryAlertPayload, type EntryAlertState } from "@/lib/registration/entryAlerts";
import { isFeatureOff, type RpcError } from "./tournamentInfo";

const untyped = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;
};

export async function fetchEntryAlertState(tournamentId: string): Promise<EntryAlertState> {
  const { data, error } = await untyped.rpc("entry_open_alert_state", { p_tournament_id: tournamentId });
  if (isFeatureOff(error)) return EMPTY_ENTRY_ALERT;
  if (error) throw new Error(error.message);
  return parseEntryAlertPayload(data);
}

export async function setEntryAlert(tournamentId: string, on: boolean): Promise<EntryAlertState> {
  const { data, error } = await untyped.rpc("set_entry_open_alert", { p_tournament_id: tournamentId, p_on: on });
  if (error) {
    if (isFeatureOff(error)) throw new Error("This isn't available yet. Try again after the next update.");
    throw new Error(error.message || "Couldn't change the alert");
  }
  return parseEntryAlertPayload(data);
}
