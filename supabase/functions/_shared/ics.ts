/**
 * iCalendar (RFC 5545) text for the live "My matches" calendar feed
 * (supabase/functions/calendar-feed). Pure: no Deno or Supabase imports, so
 * vitest checks it directly (test/lib/ics.test.ts).
 *
 * Rules kept here:
 *   - CRLF line endings, lines folded at 75 octets (UTF-8 bytes, never inside
 *     a character), continuation lines start with one space;
 *   - TEXT values escape backslash, semicolon, comma and newlines;
 *   - times are UTC ("...Z"), so no VTIMEZONE block is needed.
 */
import { courtLabel, courtKey } from "./courtQueue.ts";
import { friendlySlotLabel } from "./slotLabel.ts";

export const ICS_PRODID = "-//IIScShuttlers//My Matches Feed//EN";
export const FEED_CALENDAR_NAME = "My matches · IISc Badminton Club";
/** How long each match takes on the calendar. */
export const MATCH_MINUTES = 45;
/** Matches older than this drop out of the feed. */
export const FEED_PAST_DAYS = 14;

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

const encoder = new TextEncoder();

/**
 * Fold one content line at 75 octets (RFC 5545 §3.1). The first line holds 75
 * octets; each continuation line is a space plus at most 74 octets.
 */
export function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const len = encoder.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (size + len > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += len;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** UTC date-time, e.g. 20261215T123000Z. */
export function icsUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

export interface IcsEvent {
  uid: string;
  start: Date;
  durationMinutes: number;
  summary: string;
  description?: string | null;
  location?: string | null;
  url?: string | null;
  cancelled?: boolean;
  /** Bumped when the event moves, so calendar apps take the new time. */
  sequence?: number | null;
}

export interface IcsCalendar {
  name: string;
  /** How often calendar apps should check for changes, e.g. "PT1H". */
  refresh?: string;
  events: IcsEvent[];
  now?: Date;
}

/** A whole VCALENDAR, CRLF line endings, folded, with a final CRLF. */
export function buildIcsCalendar(cal: IcsCalendar): string {
  const now = cal.now ?? new Date();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${ICS_PRODID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(cal.name)}`,
  ];
  if (cal.refresh) {
    lines.push(`REFRESH-INTERVAL;VALUE=DURATION:${cal.refresh}`, `X-PUBLISHED-TTL:${cal.refresh}`);
  }
  for (const e of cal.events) {
    const end = new Date(e.start.getTime() + e.durationMinutes * 60_000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${icsUtc(now)}`,
      `DTSTART:${icsUtc(e.start)}`,
      `DTEND:${icsUtc(end)}`,
    );
    if (e.sequence != null && Number.isFinite(e.sequence) && e.sequence >= 0) lines.push(`SEQUENCE:${Math.floor(e.sequence)}`);
    lines.push(`SUMMARY:${escapeIcsText(e.summary)}`);
    if (e.location) lines.push(`LOCATION:${escapeIcsText(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeIcsText(e.description)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push(`STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

// ── Tournament matches → events ─────────────────────────────────────────────

/** The tournament_matches fields the feed reads (plus the tournament's name). */
export interface FeedMatch {
  id: string;
  tournament_id: string;
  category: string | null;
  round_name: string | null;
  rubber_label?: string | null;
  team1_label: string | null;
  team2_label: string | null;
  court_number: string | null;
  scheduled_at: string | null;
  status: string | null;
  score?: string | null;
  schedule_revision?: number | null;
  tournament_name?: string | null;
}

const DISCIPLINE = /^(MS|WS|MD|WD|XD)$/i;
const DISCIPLINE_WORDS: Array<[RegExp, string]> = [
  [/mixed/i, "XD"],
  [/women'?s singles/i, "WS"],
  [/women'?s doubles/i, "WD"],
  [/men'?s singles/i, "MS"],
  [/men'?s doubles/i, "MD"],
];

/** "MS", "Men's Singles" → "MS"; anything else stays as written. */
export function shortCategory(category: string | null | undefined): string {
  const c = (category ?? "").trim();
  if (DISCIPLINE.test(c)) return c.toUpperCase();
  for (const [re, code] of DISCIPLINE_WORDS) if (re.test(c)) return code;
  return c;
}

/** "Quarterfinal" → "QF", "Round of 16" → "R16", "3rd Place Playoff" → "3rd place". */
export function shortRound(roundName: string | null | undefined): string {
  const r = (roundName ?? "").trim();
  if (!r) return "";
  if (/3rd|third/i.test(r)) return "3rd place";
  if (/quarter/i.test(r)) return "QF";
  if (/semi/i.test(r)) return "SF";
  if (/^final$/i.test(r)) return "Final";
  const of = r.match(/round of (\d+)/i);
  if (of) return `R${of[1]}`;
  const num = r.match(/^round (\d+)$/i);
  if (num) return `R${num[1]}`;
  if (/repechage/i.test(r)) return "Repechage";
  if (/play-?in/i.test(r)) return "Play-in";
  return r;
}

const side = (label: string | null | undefined) => friendlySlotLabel((label ?? "").trim()) || "TBD";

/** "MS QF: Asha vs Ravi" (a team rubber adds its label: "MD1 · SF: …"). */
export function matchSummary(m: Pick<FeedMatch, "category" | "round_name" | "rubber_label" | "team1_label" | "team2_label">): string {
  const head = [m.rubber_label?.trim() || shortCategory(m.category), shortRound(m.round_name)].filter(Boolean);
  const vs = `${side(m.team1_label)} vs ${side(m.team2_label)}`;
  if (head.length === 0) return vs;
  return m.rubber_label?.trim() ? `${head.join(" · ")}: ${vs}` : `${head.join(" ")}: ${vs}`;
}

/** "Court 2", a named court as written, or null when no court is set. */
export function matchLocation(court: string | null | undefined): string | null {
  return courtKey(court) ? courtLabel(court ?? "") : null;
}

const CANCELLED = new Set(["walkover", "cancelled", "canceled"]);

export function isCancelledMatch(status: string | null | undefined): boolean {
  return CANCELLED.has((status ?? "").toLowerCase());
}

/** Public match page, e.g. https://…/IIScBadmintonClub/tournaments/<t>/matches/<m>. */
export function matchPageUrl(siteUrl: string, m: Pick<FeedMatch, "id" | "tournament_id">): string {
  return `${siteUrl.replace(/\/+$/, "")}/tournaments/${m.tournament_id}/matches/${m.id}`;
}

/** One calendar event per timed match; matches without a time are skipped. */
export function matchToEvent(m: FeedMatch, siteUrl: string): IcsEvent | null {
  if (!m.scheduled_at) return null;
  const start = new Date(m.scheduled_at);
  if (Number.isNaN(start.getTime())) return null;
  const url = matchPageUrl(siteUrl, m);
  const status = (m.status ?? "").toLowerCase();
  const notes = [
    m.tournament_name?.trim() || null,
    m.round_name?.trim() || null,
    status === "completed" && m.score?.trim() ? `Result: ${m.score.trim()}` : null,
    status === "walkover" ? "Walkover: this match won't be played." : null,
    isCancelledMatch(status) || status === "completed" ? null : "Times can shift on the day. This calendar updates itself.",
    url,
  ].filter(Boolean);
  return {
    uid: `${m.id}@iisc-badminton`,
    start,
    durationMinutes: MATCH_MINUTES,
    summary: matchSummary(m),
    location: matchLocation(m.court_number),
    description: notes.join("\n"),
    url,
    cancelled: isCancelledMatch(status),
    sequence: m.schedule_revision ?? null,
  };
}

/** The whole feed for one player's matches, oldest first. */
export function buildMatchFeed(matches: FeedMatch[], siteUrl: string, now = new Date()): string {
  const events = matches
    .map((m) => matchToEvent(m, siteUrl))
    .filter((e): e is IcsEvent => e !== null)
    .sort((a, b) => a.start.getTime() - b.start.getTime() || a.uid.localeCompare(b.uid));
  return buildIcsCalendar({ name: FEED_CALENDAR_NAME, refresh: "PT1H", events, now });
}

/** Tokens are made by my_calendar_token(): 64 lowercase hex characters. */
export function isFeedToken(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[a-f0-9]{32,128}$/.test(value);
}
