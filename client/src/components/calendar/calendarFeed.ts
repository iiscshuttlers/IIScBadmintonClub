/**
 * Links for the live "My matches" calendar (edge function calendar-feed,
 * migration 20261215180000). Pure, so the rules are unit-tested.
 */

/** https feed URL for a token: `<supabase>/functions/v1/calendar-feed?t=<token>`. */
export function calendarFeedUrl(supabaseUrl: string | null | undefined, token: string): string {
  const base = (supabaseUrl ?? "").trim().replace(/\/+$/, "");
  return `${base}/functions/v1/calendar-feed?t=${encodeURIComponent(token)}`;
}

/** The same feed as a webcal:// link (phones open it in their calendar app). */
export function webcalUrl(feedUrl: string): string {
  return feedUrl.replace(/^https?:\/\//i, "webcal://");
}

/** Google Calendar's "add calendar from URL" page for the feed. */
export function googleCalendarUrl(feedUrl: string): string {
  return `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcalUrl(feedUrl))}`;
}

/**
 * The database change isn't applied yet (missing function or table), or the
 * caller can't use it: hide the card instead of showing an error.
 */
export function isFeedUnavailable(err: { code?: string | null } | null | undefined): boolean {
  return !!err?.code && ["PGRST202", "PGRST205", "42883", "42P01", "42501"].includes(err.code);
}
