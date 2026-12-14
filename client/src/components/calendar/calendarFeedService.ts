/**
 * Calendar feed token reads/writes. calendar_feed_tokens and my_calendar_token()
 * come from migration 20261215180000 and aren't in the generated types yet,
 * hence the untyped casts. Reading never creates a token; only "Get my
 * calendar link" (my_calendar_token) does.
 */
import { supabase } from "@/lib/supabase";
import { isFeedUnavailable } from "./calendarFeed";

type PgError = { message?: string; code?: string } | null;

export interface CalendarTokenState {
  /** False until the database change is applied: the card stays hidden. */
  available: boolean;
  token: string | null;
}

/** The signed-in member's token, if they made one (RLS: own row only). */
export async function fetchMyCalendarToken(playerId: string): Promise<CalendarTokenState> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.from as any)("calendar_feed_tokens")
    .select("token")
    .eq("player_id", playerId)
    .maybeSingle();
  if (error) {
    if (isFeedUnavailable(error)) return { available: false, token: null };
    throw error;
  }
  return { available: true, token: (data as { token?: string } | null)?.token ?? null };
}

export class CalendarFeedUnavailableError extends Error {}

/** Makes the token on first use; `reset` replaces it (the old link stops working). */
export async function requestCalendarToken(reset = false): Promise<string> {
  // Bound: a bare `supabase.rpc` reference loses `this` and every call throws.
  const rpc = supabase.rpc.bind(supabase) as unknown as (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: PgError }>;
  const { data, error } = await rpc("my_calendar_token", { p_reset: reset });
  if (error) {
    if (isFeedUnavailable(error) && error.code !== "42501") throw new CalendarFeedUnavailableError("Calendar links aren't available yet.");
    throw new Error(error.message || "Couldn't make your calendar link");
  }
  if (typeof data !== "string" || !data) throw new Error("Couldn't make your calendar link");
  return data;
}
