import { describe, expect, it } from "vitest";
import {
  TOURNAMENT_INFO_FIELDS,
  hasTournamentInfo,
  parseTournamentInfo,
  sameTournamentInfo,
  tournamentInfoItems,
  tournamentInfoTeaser,
} from "./tournamentInfo";

describe("parseTournamentInfo", () => {
  it("keeps known keys, trimmed, and drops empty ones", () => {
    expect(
      parseTournamentInfo({ reporting: "  30 min before  ", rules: "", shuttle: "   ", dress_code: "Whites", other: "x" }),
    ).toEqual({ reporting: "30 min before", dress_code: "Whites" });
  });

  it("ignores non-string values and non-objects", () => {
    expect(parseTournamentInfo({ rules: 21, notes: null, shuttle: ["a"] })).toEqual({});
    expect(parseTournamentInfo(null)).toEqual({});
    expect(parseTournamentInfo([{ rules: "x" }])).toEqual({});
    expect(parseTournamentInfo(42)).toEqual({});
  });

  it("reads a JSON string and survives a broken one", () => {
    expect(parseTournamentInfo('{"notes":"Bring water"}')).toEqual({ notes: "Bring water" });
    expect(parseTournamentInfo("{not json")).toEqual({});
  });

  it("caps each field at the same length as the server", () => {
    const reporting = TOURNAMENT_INFO_FIELDS.find((f) => f.key === "reporting")!;
    expect(reporting.max).toBe(300);
    const out = parseTournamentInfo({ reporting: "a".repeat(400), notes: "b".repeat(2500) });
    expect(out.reporting).toHaveLength(300);
    expect(out.notes).toHaveLength(2000);
  });
});

describe("tournamentInfoItems", () => {
  it("lists filled fields in display order with their labels", () => {
    const items = tournamentInfoItems({ notes: "N", reporting: "R", rules: "Best of 3" });
    expect(items.map((i) => i.key)).toEqual(["reporting", "rules", "notes"]);
    expect(items[1]).toMatchObject({ label: "Playing rules and scoring", value: "Best of 3" });
  });

  it("nothing filled means no section", () => {
    expect(hasTournamentInfo(null)).toBe(false);
    expect(hasTournamentInfo({ rules: "  " })).toBe(false);
    expect(hasTournamentInfo({ shuttle: "Mavis 350" })).toBe(true);
  });
});

describe("tournamentInfoTeaser", () => {
  it("names what's filled for the you're-in message", () => {
    expect(tournamentInfoTeaser({})).toBeNull();
    expect(tournamentInfoTeaser({ dress_code: "Whites" })).toBe("dress code");
    expect(tournamentInfoTeaser({ reporting: "R", rules: "X" })).toBe("reporting time and rules");
    expect(tournamentInfoTeaser({ reporting: "R", rules: "X", shuttle: "S" })).toBe("reporting time, rules and more");
  });
});

describe("sameTournamentInfo", () => {
  it("ignores whitespace and empty fields", () => {
    expect(sameTournamentInfo({ rules: " A " }, { rules: "A", notes: "" })).toBe(true);
    expect(sameTournamentInfo({ rules: "A" }, { rules: "B" })).toBe(false);
    expect(sameTournamentInfo(null, {})).toBe(true);
  });
});
