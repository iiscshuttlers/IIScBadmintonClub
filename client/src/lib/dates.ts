/**
 * The one place for dates and times in the client.
 *
 * The club plays in Bengaluru, so every date and time anyone sees — players,
 * viewers and admins — is India Standard Time (IST, Asia/Kolkata, UTC+5:30),
 * whatever the device's own time zone or language. Every date or time an admin
 * types into a form is read as IST too.
 *
 * Storage formats do not change: date-only columns stay "YYYY-MM-DD" and
 * timestamps stay ISO instants. Only how they are shown and how form inputs
 * are converted goes through here.
 *
 * IST has been a fixed UTC+5:30 offset with no daylight saving since 1945, so
 * the wall-clock parts are computed by shifting the instant by 5h30m rather
 * than through Intl. That keeps the output identical on every browser and ICU
 * version (no "Sept" vs "Sep", "PM" vs "pm" or narrow no-break spaces).
 *
 * Rules of thumb:
 *   - A bare "YYYY-MM-DD" is an IST calendar date, never shifted.
 *   - A date-time string without a zone ("2026-12-05T18:30") is IST wall time.
 *   - Anything else (ISO with Z/offset, epoch ms, Date) is an instant.
 *
 * scripts/check-dates.mjs fails the build on toLocale*String(),
 * new Intl.DateTimeFormat and toISOString()-as-a-day anywhere else in
 * client/src.
 */

export const IST_TZ = "Asia/Kolkata";
export const IST_OFFSET_MINUTES = 330;
const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60_000;
const DAY_MS = 86_400_000;

export type DateInput = Date | string | number | null | undefined;

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Date-time without a zone, as typed into an input or kept in old JSON: IST wall time. */
const NAIVE_DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;
const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

const pad2 = (n: number) => String(n).padStart(2, "0");

// ── Parsing ─────────────────────────────────────────────────────────────────

/** True for a bare calendar date "YYYY-MM-DD" (no time, no zone). */
export function isDateOnly(value: unknown): value is string {
  return typeof value === "string" && DATE_ONLY_RE.test(value.trim());
}

/** The instant at the given IST wall-clock time. `month` is 1–12. */
export function istWallTime(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, ms = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms) - IST_OFFSET_MS);
}

/**
 * Parse anything date-like into an instant, or null when it is empty or not a
 * real date. A bare "YYYY-MM-DD" becomes 00:00 IST that day; a zone-less
 * date-time is read as IST wall time.
 */
export function toDate(value: DateInput): Date | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return new Date(value);
  }
  const s = String(value).trim();
  let m = DATE_ONLY_RE.exec(s);
  if (m) return validWall(+m[1], +m[2], +m[3]);
  m = NAIVE_DATE_TIME_RE.exec(s);
  if (m) {
    const ms = m[7] ? Math.round(Number(`0.${m[7]}`) * 1000) : 0;
    return validWall(+m[1], +m[2], +m[3], +m[4], +m[5], m[6] ? +m[6] : 0, ms);
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function validWall(y: number, mo: number, d: number, h = 0, mi = 0, s = 0, ms = 0): Date | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const date = istWallTime(y, mo, d, h, mi, s, ms);
  // Reject roll-overs such as 31 Feb.
  const p = istParts(date)!;
  return p.year === y && p.month === mo && p.day === d ? date : null;
}

export interface TimestampOptions {
  /** Where a bare date sits inside its IST day: "start" (00:00, default) or "end" (23:59:59.999). */
  dateOnlyAt?: "start" | "end";
}

/**
 * Epoch milliseconds for sorting and comparing, NaN when not a date.
 * `{ dateOnlyAt: "end" }` lets a date-only value count as its whole IST day,
 * so a notice dated today sorts above a post from earlier today.
 */
export function toTimestamp(value: DateInput, opts: TimestampOptions = {}): number {
  const d = toDate(value);
  if (!d) return Number.NaN;
  if (opts.dateOnlyAt === "end" && isDateOnly(value)) return d.getTime() + DAY_MS - 1;
  return d.getTime();
}

// ── IST parts ───────────────────────────────────────────────────────────────

export interface ISTParts {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
}

/** The IST wall-clock parts of a value — use instead of getHours(), getDate(), getDay()… */
export function istParts(value: DateInput): ISTParts | null {
  const d = toDate(value);
  if (!d) return null;
  const s = new Date(d.getTime() + IST_OFFSET_MS);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth() + 1,
    day: s.getUTCDate(),
    hour: s.getUTCHours(),
    minute: s.getUTCMinutes(),
    second: s.getUTCSeconds(),
    weekday: s.getUTCDay(),
  };
}

/** The current year in IST. */
export function currentYearIST(now: DateInput = new Date()): number {
  return istParts(now)?.year ?? new Date().getUTCFullYear();
}

// ── Calendar days ("YYYY-MM-DD" in IST) ─────────────────────────────────────

const keyOf = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}`;

/** The IST calendar day of a value as "YYYY-MM-DD"; a bare date passes through unchanged. Null when not a date. */
export function istDayKey(value: DateInput): string | null {
  if (typeof value === "string" && isDateOnly(value)) return toDate(value) ? value.trim() : null;
  const p = istParts(value);
  return p ? keyOf(p.year, p.month, p.day) : null;
}

/** Today in IST as "YYYY-MM-DD". */
export function todayIST(now: DateInput = new Date()): string {
  return istDayKey(now) ?? istDayKey(new Date())!;
}

/** Calendar arithmetic on a "YYYY-MM-DD" day (or the IST day of any value): addDays("2026-12-31", 1) → "2027-01-01". */
export function addDays(day: DateInput, n: number): string {
  const key = istDayKey(day);
  if (!key) return "";
  const [y, m, d] = key.split("-").map(Number);
  const u = new Date(Date.UTC(y, m - 1, d + n));
  return keyOf(u.getUTCFullYear(), u.getUTCMonth() + 1, u.getUTCDate());
}

/** Whole IST calendar days from `from` to `to` (positive when `to` is later). NaN when either is not a date. */
export function daysBetween(from: DateInput, to: DateInput): number {
  const a = istDayKey(from);
  const b = istDayKey(to);
  if (!a || !b) return Number.NaN;
  const utc = (k: string) => {
    const [y, m, d] = k.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(b) - utc(a)) / DAY_MS);
}

/** The instant 00:00 IST starts the day of `value`. */
export function istDayStart(value: DateInput): Date | null {
  const key = istDayKey(value);
  return key ? toDate(key) : null;
}

/** The last millisecond (23:59:59.999 IST) of the day of `value`. */
export function istDayEnd(value: DateInput): Date | null {
  const start = istDayStart(value);
  return start ? new Date(start.getTime() + DAY_MS - 1) : null;
}

/** Days in a month (month 1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Weekday (0 = Sunday) of a "YYYY-MM-DD" day, or of the IST day of any value. */
export function istWeekday(value: DateInput): number | null {
  return istParts(value)?.weekday ?? null;
}

// ── Display ─────────────────────────────────────────────────────────────────

export interface DateFormatOptions {
  /** "always" (default), "never", or "auto" — left out when it is the current IST year. */
  year?: "always" | "never" | "auto";
  /** "short" (default) → "Dec", "long" → "December". */
  month?: "short" | "long";
  /** Prefix the weekday: "short" → "Sat, 5 Dec 2026", "long" → "Saturday, 5 Dec 2026". */
  weekday?: "short" | "long";
  /** Reference time for year: "auto" (tests). */
  now?: DateInput;
}

function showYear(p: ISTParts, opts: DateFormatOptions): boolean {
  const mode = opts.year ?? "always";
  if (mode === "always") return true;
  if (mode === "never") return false;
  return p.year !== currentYearIST(opts.now ?? new Date());
}

function datePart(p: ISTParts, opts: DateFormatOptions): string {
  const month = (opts.month === "long" ? MONTHS_LONG : MONTHS_SHORT)[p.month - 1];
  const base = `${p.day} ${month}${showYear(p, opts) ? ` ${p.year}` : ""}`;
  if (!opts.weekday) return base;
  const wd = (opts.weekday === "long" ? WEEKDAYS_LONG : WEEKDAYS_SHORT)[p.weekday];
  return `${wd}, ${base}`;
}

/** "5 Dec 2026" (IST). Empty string when the value is not a date. */
export function formatDate(value: DateInput, opts: DateFormatOptions = {}): string {
  const p = istParts(value);
  return p ? datePart(p, opts) : "";
}

export interface TimeFormatOptions {
  /** "12h" (default) → "6:30 pm"; "24h" → "18:30". */
  clock?: "12h" | "24h";
  /** Add seconds: "6:30:05 pm" / "18:30:05". */
  seconds?: boolean;
}

function timePart(p: ISTParts, opts: TimeFormatOptions): string {
  const sec = opts.seconds ? `:${pad2(p.second)}` : "";
  if (opts.clock === "24h") return `${pad2(p.hour)}:${pad2(p.minute)}${sec}`;
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${pad2(p.minute)}${sec} ${p.hour < 12 ? "am" : "pm"}`;
}

/** "6:30 pm" (IST). A bare "HH:mm" wall time is formatted as is. Empty string when not a time. */
export function formatTime(value: DateInput, opts: TimeFormatOptions = {}): string {
  if (typeof value === "string") {
    const t = TIME_RE.exec(value.trim());
    if (t) {
      const hour = +t[1];
      const minute = +t[2];
      if (hour > 23 || minute > 59) return "";
      return timePart({ year: 0, month: 1, day: 1, hour, minute, second: t[3] ? +t[3] : 0, weekday: 0 }, opts);
    }
  }
  const p = istParts(value);
  return p ? timePart(p, opts) : "";
}

/** "5 Dec 2026, 6:30 pm" (IST). Takes the date and time options together. */
export function formatDateTime(value: DateInput, opts: DateFormatOptions & TimeFormatOptions = {}): string {
  const p = istParts(value);
  return p ? `${datePart(p, opts)}, ${timePart(p, opts)}` : "";
}

/** "Sat" / "Saturday" (IST). */
export function formatWeekday(value: DateInput, style: "short" | "long" = "short"): string {
  const p = istParts(value);
  return p ? (style === "long" ? WEEKDAYS_LONG : WEEKDAYS_SHORT)[p.weekday] : "";
}

/** "Dec" / "December" (IST). */
export function formatMonth(value: DateInput, style: "short" | "long" = "short"): string {
  const p = istParts(value);
  return p ? (style === "long" ? MONTHS_LONG : MONTHS_SHORT)[p.month - 1] : "";
}

/** "December 2026" (or "Dec 2026" with style "short"). */
export function formatMonthYear(value: DateInput, style: "short" | "long" = "long"): string {
  const p = istParts(value);
  return p ? `${(style === "long" ? MONTHS_LONG : MONTHS_SHORT)[p.month - 1]} ${p.year}` : "";
}

/** Name of a month number 1–12. */
export function monthName(month: number, style: "short" | "long" = "short"): string {
  return (style === "long" ? MONTHS_LONG : MONTHS_SHORT)[month - 1] ?? "";
}

/**
 * Short IST date range without repeats: "16–18 Oct 2026", "28 Nov – 2 Dec 2026",
 * "30 Dec 2026 – 2 Jan 2027". Null when neither end is a date.
 */
export function formatDateRange(start: DateInput, end: DateInput): string | null {
  const s = istParts(start);
  const e = istParts(end);
  if (!s || !e) return s ? datePart(s, {}) : e ? datePart(e, {}) : null;
  const full = (p: ISTParts) => datePart(p, {});
  if (full(s) === full(e)) return full(s);
  if (s.year === e.year) {
    if (s.month === e.month) return `${s.day}–${full(e)}`;
    return `${datePart(s, { year: "never" })} – ${full(e)}`;
  }
  return `${full(s)} – ${full(e)}`;
}

/**
 * Relative time for recent activity: "just now", "5 min ago", "3 h ago",
 * "yesterday", "4 days ago", then the IST date ("5 Dec", "5 Dec 2025").
 * Future values read "in 5 min", "in 3 h", "tomorrow", "in 4 days".
 */
export function formatRelative(value: DateInput, now: DateInput = new Date()): string {
  const d = toDate(value);
  const n = toDate(now);
  if (!d || !n) return "";
  const diff = n.getTime() - d.getTime();
  const abs = Math.abs(diff);
  const future = diff < 0;
  if (abs < 60_000) return "just now";
  if (abs < 3_600_000) {
    const m = Math.floor(abs / 60_000);
    return future ? `in ${m} min` : `${m} min ago`;
  }
  const days = daysBetween(n, d);
  if (abs < 6 * 3_600_000 || days === 0) {
    const h = Math.floor(abs / 3_600_000);
    return future ? `in ${h} h` : `${h} h ago`;
  }
  if (days === -1) return "yesterday";
  if (days === 1) return "tomorrow";
  if (Math.abs(days) < 7) return future ? `in ${days} days` : `${-days} days ago`;
  return formatDate(d, { year: "auto", now: n });
}

// ── Form inputs ─────────────────────────────────────────────────────────────

/** Value for <input type="date">: the IST day "YYYY-MM-DD", or "" when empty. */
export function toDateInputValue(value: DateInput): string {
  return istDayKey(value) ?? "";
}

/** Value for <input type="time">: the IST wall time "HH:mm", or "" when empty. */
export function toTimeInputValue(value: DateInput): string {
  if (typeof value === "string" && TIME_RE.test(value.trim())) {
    const [h, m] = value.trim().split(":");
    return `${pad2(+h)}:${m}`;
  }
  const p = istParts(value);
  return p ? `${pad2(p.hour)}:${pad2(p.minute)}` : "";
}

/** Value for <input type="datetime-local">: the IST wall time "YYYY-MM-DDTHH:mm", or "" when empty. */
export function toDateTimeInputValue(value: DateInput): string {
  const p = istParts(value);
  return p ? `${keyOf(p.year, p.month, p.day)}T${pad2(p.hour)}:${pad2(p.minute)}` : "";
}

/**
 * Read a datetime-local value ("YYYY-MM-DDTHH:mm") as IST wall time and return
 * the ISO instant (UTC "…Z", the format already stored). Null when empty or invalid.
 */
export function fromDateTimeInputValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = NAIVE_DATE_TIME_RE.exec(value.trim());
  if (!m) return null;
  return toDate(value.trim())?.toISOString() ?? null;
}

/** Combine a date input ("YYYY-MM-DD") and a time input ("HH:mm") read as IST into an ISO instant. */
export function fromDateAndTimeInputs(date: string | null | undefined, time: string | null | undefined): string | null {
  if (!date || !isDateOnly(date)) return null;
  const t = TIME_RE.exec((time || "00:00").trim());
  if (!t) return null;
  return fromDateTimeInputValue(`${date.trim()}T${pad2(+t[1])}:${t[2]}${t[3] ? `:${t[3]}` : ""}`);
}

// ── Files ───────────────────────────────────────────────────────────────────

/** IST day for export file names: "players_export_2026-12-05.csv". */
export function fileDateStamp(now: DateInput = new Date()): string {
  return todayIST(now);
}

/** IST date and time for export headers: "5 Dec 2026, 6:30 pm IST". */
export function generatedAtLabel(now: DateInput = new Date()): string {
  return `${formatDateTime(now)} IST`;
}
