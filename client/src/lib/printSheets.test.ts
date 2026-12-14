import { describe, expect, it } from "vitest";
import {
  NO_COURT,
  categoryName,
  courtChoices,
  dayChoices,
  orderOfPlayByCourt,
  parsePrintFilters,
  printHeading,
  printQuery,
  printableMatches,
  scoreSheetOf,
  scoringNote,
  sheetPages,
  type PrintMatch,
} from "./printSheets";

let n = 0;
function m(over: Partial<PrintMatch> = {}): PrintMatch {
  n++;
  return {
    id: `m${n}`,
    category: "MS",
    match_code: `MS_R1_0${n}`,
    round: 1,
    round_name: "Round of 16",
    match_number: n,
    team1_label: `A${n}`,
    team2_label: `B${n}`,
    court_number: null,
    scheduled_at: null,
    status: "scheduled",
    ...over,
  };
}

// 6:00 pm and 7:00 pm IST on 15 Dec; 9:00 am IST on 16 Dec.
const T6 = "2026-12-15T12:30:00.000Z";
const T7 = "2026-12-15T13:30:00.000Z";
const NEXT_DAY = "2026-12-16T03:30:00.000Z";

describe("print filters", () => {
  it("reads court and day from the query", () => {
    expect(parsePrintFilters("?court=C2&day=2026-12-15")).toEqual({ court: "C2", day: "2026-12-15" });
    expect(parsePrintFilters("court=none")).toEqual({ court: NO_COURT, day: null });
    expect(parsePrintFilters("?court=TBD&day=15-12-2026")).toEqual({ court: null, day: null });
    expect(printQuery({ court: "2", day: "2026-12-15" })).toBe("?court=2&day=2026-12-15");
    expect(printQuery({})).toBe("");
  });

  it("titles the print-out", () => {
    expect(printHeading({ court: "c2", day: "2026-12-15" })).toBe("Court 2 · Tue, 15 Dec 2026");
    expect(printHeading({ court: null, day: null })).toBe("All courts");
    expect(printHeading({ court: NO_COURT, day: null })).toBe("No court yet");
  });
});

describe("printable matches", () => {
  const rows = [
    m({ court_number: "Court 1", scheduled_at: T7 }),
    m({ court_number: "1", scheduled_at: T6 }),
    m({ court_number: "C1", status: "completed", scheduled_at: T6 }),
    m({ court_number: "2", scheduled_at: T6 }),
    m({ court_number: "C2", team2_label: "BYE" }),
    m({ court_number: null }),
    m({ court_number: "Court", scheduled_at: NEXT_DAY }),
  ];

  it("drops finished matches and byes, and sorts by court then time", () => {
    const out = printableMatches(rows, { court: null, day: null });
    expect(out.map((x) => [x.court_number, x.scheduled_at])).toEqual([
      ["1", T6],
      ["Court 1", T7],
      ["2", T6],
      // No court: planned ones by time, then those with no time yet.
      ["Court", NEXT_DAY],
      [null, null],
    ]);
  });

  it("treats 1, C1 and Court 1 as one court", () => {
    const out = printableMatches(rows, { court: "c1", day: null });
    expect(out.map((x) => x.court_number)).toEqual(["1", "Court 1"]);
  });

  it("filters to matches without a court ('Court' is a placeholder)", () => {
    const out = printableMatches(rows, { court: NO_COURT, day: null });
    expect(out.map((x) => x.court_number)).toEqual(["Court", null]);
  });

  it("keeps the IST day's matches and those with no time yet", () => {
    const out = printableMatches(rows, { court: null, day: "2026-12-15" });
    expect(out.some((x) => x.scheduled_at === NEXT_DAY)).toBe(false);
    expect(out.some((x) => x.scheduled_at === null)).toBe(true);
  });
});

describe("order of play", () => {
  it("groups each physical court once, numbered first and unassigned last", () => {
    const groups = orderOfPlayByCourt([
      m({ court_number: "Centre", scheduled_at: T6 }),
      m({ court_number: "10", scheduled_at: T6 }),
      m({ court_number: "C2", scheduled_at: T7 }),
      m({ court_number: "Court 2", scheduled_at: T6 }),
      m({ court_number: "TBD" }),
    ]);
    expect(groups.map((g) => [g.label, g.matches.length])).toEqual([
      ["Court 2", 2],
      ["Court 10", 1],
      ["Centre", 1],
      ["No court yet", 1],
    ]);
    expect(groups[0].matches.map((x) => x.scheduled_at)).toEqual([T6, T7]);
  });

  it("offers each court and day once", () => {
    const rows = [m({ court_number: "C3", scheduled_at: T6 }), m({ court_number: "3", scheduled_at: NEXT_DAY }), m({ court_number: "1" }), m({})];
    expect(courtChoices(rows)).toEqual([
      { value: "1", label: "Court 1" },
      { value: "3", label: "Court 3" },
      { value: NO_COURT, label: "No court yet" },
    ]);
    expect(dayChoices(rows)).toEqual(["2026-12-15", "2026-12-16"]);
  });
});

describe("score sheets", () => {
  it("puts two sheets on a page", () => {
    expect(sheetPages([1, 2, 3, 4, 5])).toEqual([[1, 2], [3, 4], [5]]);
    expect(sheetPages([])).toEqual([]);
  });

  it("shows category, round, court, time and readable sides", () => {
    const s = scoreSheetOf(
      m({ category: "XD", round_name: "Semifinal", match_code: "XD_SF_01", court_number: "c3", scheduled_at: T6, team1_label: "Winner of XD_QF_02", team2_label: "" }),
    );
    expect(s).toMatchObject({
      category: "Mixed Doubles",
      round: "Semifinal",
      code: "XD_SF_01",
      court: "Court 3",
      time: "6:00 pm",
      side1: "Winner of QF #2",
      side2: "To be decided",
      games: 3,
    });
    expect(s.scoring).toBe(scoringNote(21, 3));
  });

  it("explains the scoring", () => {
    expect(scoringNote(21, 3)).toBe("Best of 3 games to 21. Interval when a side reaches 11. Change ends after each game, and at 11 in game 3.");
    expect(scoringNote(30, 1)).toBe("One game to 30. Interval when a side reaches 15; change ends then.");
    expect(scoreSheetOf(m({ points_to_win: 15, best_of_sets: 3 })).scoring).toContain("games to 15");
  });

  it("names categories", () => {
    expect(categoryName("ws")).toBe("Women's Singles");
    expect(categoryName("U19 Boys")).toBe("U19 Boys");
    expect(categoryName(null)).toBe("");
  });
});
