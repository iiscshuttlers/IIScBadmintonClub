import { describe, expect, it } from "vitest";
import { calendarFeedUrl, googleCalendarUrl, isFeedUnavailable, webcalUrl } from "./calendarFeed";

const TOKEN = "ab".repeat(32);

describe("calendar feed links", () => {
  it("builds the function URL", () => {
    expect(calendarFeedUrl("https://x.supabase.co/", TOKEN)).toBe(`https://x.supabase.co/functions/v1/calendar-feed?t=${TOKEN}`);
    expect(calendarFeedUrl("https://x.supabase.co", TOKEN)).toBe(`https://x.supabase.co/functions/v1/calendar-feed?t=${TOKEN}`);
  });

  it("turns it into a webcal link", () => {
    expect(webcalUrl(`https://x.supabase.co/functions/v1/calendar-feed?t=${TOKEN}`)).toBe(
      `webcal://x.supabase.co/functions/v1/calendar-feed?t=${TOKEN}`,
    );
  });

  it("links Google Calendar's add-by-URL page with the encoded webcal link", () => {
    const url = googleCalendarUrl(`https://x.supabase.co/functions/v1/calendar-feed?t=${TOKEN}`);
    expect(url.startsWith("https://calendar.google.com/calendar/render?cid=")).toBe(true);
    expect(decodeURIComponent(url.split("cid=")[1])).toBe(`webcal://x.supabase.co/functions/v1/calendar-feed?t=${TOKEN}`);
  });

  it("treats a missing function or table as not available yet", () => {
    expect(isFeedUnavailable({ code: "PGRST202" })).toBe(true);
    expect(isFeedUnavailable({ code: "42P01" })).toBe(true);
    expect(isFeedUnavailable({ code: "PGRST205" })).toBe(true);
    expect(isFeedUnavailable({ code: "23505" })).toBe(false);
    expect(isFeedUnavailable(null)).toBe(false);
  });
});
