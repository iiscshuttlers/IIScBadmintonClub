import { describe, expect, it } from "vitest";
import {
  buildIcsCalendar, buildMatchFeed, escapeIcsText, foldIcsLine, icsUtc, isCancelledMatch, isFeedToken, matchLocation,
  matchSummary, matchToEvent, shortCategory, shortRound, type FeedMatch,
} from "../../supabase/functions/_shared/ics";

const SITE = "https://iiscshuttlers.github.io/IIScBadmintonClub";
const NOW = new Date("2026-12-15T06:00:00Z");

const match = (over: Partial<FeedMatch> = {}): FeedMatch => ({
  id: "m1",
  tournament_id: "t1",
  category: "MS",
  round_name: "Quarterfinal",
  team1_label: "Asha",
  team2_label: "Ravi",
  court_number: "C2",
  scheduled_at: "2026-12-20T04:30:00Z",
  status: "scheduled",
  schedule_revision: 2,
  tournament_name: "Winter Open 2026",
  ...over,
});

const octets = (s: string) => new TextEncoder().encode(s).length;

describe("escapeIcsText", () => {
  it("escapes backslash, semicolon, comma and newlines", () => {
    expect(escapeIcsText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });
});

describe("foldIcsLine", () => {
  it("leaves short lines alone", () => {
    expect(foldIcsLine("SUMMARY:short")).toBe("SUMMARY:short");
  });
  it("folds at 75 octets with a leading space on continuation lines", () => {
    const line = `DESCRIPTION:${"x".repeat(200)}`;
    const parts = foldIcsLine(line).split("\r\n");
    expect(octets(parts[0])).toBe(75);
    for (const p of parts.slice(1)) {
      expect(p.startsWith(" ")).toBe(true);
      expect(octets(p)).toBeLessThanOrEqual(75);
    }
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join("")).toBe(line);
  });
  it("never splits a multi-byte character", () => {
    const line = `X-WR-CALNAME:${"·".repeat(60)}`;
    const parts = foldIcsLine(line).split("\r\n");
    for (const p of parts) expect(octets(p)).toBeLessThanOrEqual(75);
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join("")).toBe(line);
  });
});

describe("icsUtc", () => {
  it("writes UTC basic format", () => {
    expect(icsUtc(new Date("2026-12-20T04:30:05Z"))).toBe("20261220T043005Z");
  });
});

describe("short labels", () => {
  it("shortens categories", () => {
    expect(shortCategory("ms")).toBe("MS");
    expect(shortCategory("Mixed Doubles")).toBe("XD");
    expect(shortCategory("Women's Doubles")).toBe("WD");
    expect(shortCategory("Men's Singles")).toBe("MS");
    expect(shortCategory("Veterans")).toBe("Veterans");
  });
  it("shortens rounds", () => {
    expect(shortRound("Quarterfinal")).toBe("QF");
    expect(shortRound("Quarter-final")).toBe("QF");
    expect(shortRound("Semi-Final")).toBe("SF");
    expect(shortRound("Final")).toBe("Final");
    expect(shortRound("Round of 16")).toBe("R16");
    expect(shortRound("Round 1")).toBe("R1");
    expect(shortRound("3rd Place Playoff")).toBe("3rd place");
    expect(shortRound("Repechage")).toBe("Repechage");
    expect(shortRound(null)).toBe("");
  });
  it("builds the summary", () => {
    expect(matchSummary(match())).toBe("MS QF: Asha vs Ravi");
    expect(matchSummary(match({ team2_label: "Winner of MS_QF_02", round_name: "Semifinal" }))).toBe("MS SF: Asha vs Winner of QF #2");
    expect(matchSummary(match({ team1_label: null, round_name: null, category: null }))).toBe("TBD vs Ravi");
    expect(matchSummary(match({ rubber_label: "MD1", round_name: "Final" }))).toBe("MD1 · Final: Asha vs Ravi");
  });
  it("says the court as people do", () => {
    expect(matchLocation("C2")).toBe("Court 2");
    expect(matchLocation("2")).toBe("Court 2");
    expect(matchLocation("Centre Court")).toBe("Centre Court");
    expect(matchLocation("TBD")).toBeNull();
    expect(matchLocation(null)).toBeNull();
  });
});

describe("matchToEvent", () => {
  it("maps a scheduled match", () => {
    const e = matchToEvent(match(), SITE)!;
    expect(e.uid).toBe("m1@iisc-badminton");
    expect(e.durationMinutes).toBe(45);
    expect(e.location).toBe("Court 2");
    expect(e.url).toBe(`${SITE}/tournaments/t1/matches/m1`);
    expect(e.description).toContain(`${SITE}/tournaments/t1/matches/m1`);
    expect(e.description).toContain("Winter Open 2026");
    expect(e.cancelled).toBe(false);
    expect(e.sequence).toBe(2);
  });
  it("skips matches without a time", () => {
    expect(matchToEvent(match({ scheduled_at: null }), SITE)).toBeNull();
    expect(matchToEvent(match({ scheduled_at: "not a date" }), SITE)).toBeNull();
  });
  it("cancels walkovers and cancelled matches", () => {
    expect(isCancelledMatch("walkover")).toBe(true);
    expect(isCancelledMatch("Cancelled")).toBe(true);
    expect(isCancelledMatch("completed")).toBe(false);
    expect(matchToEvent(match({ status: "walkover" }), SITE)!.cancelled).toBe(true);
  });
  it("adds the result to finished matches", () => {
    expect(matchToEvent(match({ status: "completed", score: "21-15, 21-18" }), SITE)!.description).toContain("Result: 21-15, 21-18");
  });
});

describe("buildMatchFeed", () => {
  const feed = buildMatchFeed(
    [
      match(),
      match({ id: "m0", scheduled_at: "2026-12-19T10:00:00Z", status: "walkover", court_number: null }),
      match({ id: "m2", scheduled_at: null }),
    ],
    SITE,
    NOW,
  );
  const lines = feed.split("\r\n");

  it("uses CRLF everywhere and ends with one", () => {
    expect(feed.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(feed.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });
  it("keeps every line within 75 octets", () => {
    for (const l of lines) expect(octets(l)).toBeLessThanOrEqual(75);
  });
  it("has the calendar headers", () => {
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("VERSION:2.0");
    expect(lines).toContain("X-WR-CALNAME:My matches · IISc Badminton Club");
    expect(lines).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT1H");
    expect(lines).toContain("X-PUBLISHED-TTL:PT1H");
  });
  it("has one event per timed match, oldest first, in UTC with a 45-minute slot", () => {
    expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(2);
    const uids = lines.filter((l) => l.startsWith("UID:"));
    expect(uids).toEqual(["UID:m0@iisc-badminton", "UID:m1@iisc-badminton"]);
    expect(lines).toContain("DTSTART:20261220T043000Z");
    expect(lines).toContain("DTEND:20261220T051500Z");
    expect(lines).toContain("DTSTAMP:20261215T060000Z");
    expect(lines).toContain("SUMMARY:MS QF: Asha vs Ravi");
    expect(lines).toContain("LOCATION:Court 2");
    expect(lines).toContain("STATUS:CANCELLED");
    expect(lines).toContain("STATUS:CONFIRMED");
    expect(lines).toContain("SEQUENCE:2");
  });
  it("escapes text in events", () => {
    const ics = buildIcsCalendar({
      name: "Test",
      now: NOW,
      events: [{ uid: "x@y", start: NOW, durationMinutes: 45, summary: "A, B; C" }],
    });
    expect(ics).toContain("SUMMARY:A\\, B\\; C\r\n");
    expect(ics).not.toContain("REFRESH-INTERVAL");
  });
});

describe("isFeedToken", () => {
  it("accepts hex tokens only", () => {
    expect(isFeedToken("a".repeat(64))).toBe(true);
    expect(isFeedToken("")).toBe(false);
    expect(isFeedToken(null)).toBe(false);
    expect(isFeedToken("abc")).toBe(false);
    expect(isFeedToken(`${"a".repeat(64)}'or'1'='1`)).toBe(false);
  });
});
