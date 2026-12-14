/**
 * Dates and times for people, always in India time.
 *
 * Edge functions run in UTC, so any date or time written into a push, an
 * email, a CSV or a log line meant for people goes through here. Pure module
 * (no Deno imports). registrationMessages.formatIST is the same rule for
 * registration texts; it stays there because the client imports that file.
 */
export const IST_TIME_ZONE = "Asia/Kolkata";

type When = Date | string | number;

function toDate(when: When): Date | null {
  const d = when instanceof Date ? when : new Date(when);
  return Number.isNaN(d.getTime()) ? null : d;
}

const TIME = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const DAY_KEY = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const SHORT_DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: IST_TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "6:30 PM" in India time; "" for an invalid date. */
export function formatIstTime(when: When): string {
  const d = toDate(when);
  if (!d) return "";
  const parts = TIME.formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`.trim();
}

/** "2026-12-14": the India-time calendar day, for comparing days. */
export function istDayKey(when: When): string {
  const d = toDate(when);
  return d ? DAY_KEY.format(d) : "";
}

/** "Sun, 14 Dec" (or "Sun, 14 Dec 2026") in India time. */
export function formatIstDate(when: When, opts: { withYear?: boolean } = {}): string {
  const d = toDate(when);
  if (!d) return "";
  const parts = SHORT_DATE.formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")}, ${get("day")} ${get("month")}${opts.withYear ? ` ${get("year")}` : ""}`;
}

/** "Today", "Tomorrow" or "Sun, 14 Dec", judged by the India-time calendar. */
export function formatIstDay(when: When, now: Date = new Date()): string {
  const d = toDate(when);
  if (!d) return "";
  const key = istDayKey(d);
  if (key === istDayKey(now)) return "Today";
  if (key === istDayKey(now.getTime() + 24 * 60 * 60 * 1000)) return "Tomorrow";
  return formatIstDate(d);
}

/** "Today at 6:30 PM" / "Sun, 14 Dec at 6:30 PM" in India time. */
export function formatIstDayTime(when: When, now: Date = new Date()): string {
  const d = toDate(when);
  if (!d) return "";
  return `${formatIstDay(d, now)} at ${formatIstTime(d)}`;
}

/** "Sun, 14 Dec 2026, 6:30 PM IST", for logs and admin text. */
export function formatIstStamp(when: When = new Date()): string {
  const d = toDate(when);
  if (!d) return "";
  return `${formatIstDate(d, { withYear: true })}, ${formatIstTime(d)} IST`;
}
