import { describe, expect, it } from "vitest";
import { toMatchView, type MatchRow } from "./matchView";
import { defaultMatchMinutes, estimateStart, typicalMatchMinutes } from "./playEstimate";

let n = 0;
const row = (over: Partial<MatchRow> = {}): MatchRow => ({
  id: `m${++n}`,
  tournament_id: "t1",
  category: "MS",
  match_code: null,
  round: 1,
  round_name: "Round 1",
  match_number: n,
  team1_label: "Asha",
  team2_label: "Bala",
  player1_id: `p${n}a`,
  player2_id: `p${n}b`,
  player3_id: null,
  player4_id: null,
  court_number: "1",
  status: "scheduled",
  score: null,
  sets_history: null,
  scheduled_at: null,
  started_at: null,
  ended_at: null,
  winner_side: null,
  advances_to_match: null,
  rubber_label: null,
  tie_id: null,
  points_to_win: 21,
  ...over,
});
const view = (over: Partial<MatchRow> = {}) => toMatchView(row(over));

// 14 Dec 2026, 10:00 IST = 04:30 UTC.
const NOW = Date.parse("2026-12-14T04:30:00Z");
const ist = (hhmm: string, day = "2026-12-14") => new Date(`${day}T${hhmm}:00+05:30`).toISOString();

/** Three finished matches today of the given lengths (minutes). */
function finishedToday(lengths: number[], court = "2") {
  return lengths.map((len, i) => {
    const end = Date.parse(ist("09:30")) - i * 60_000 * 40;
    return view({
      court_number: court,
      status: "completed",
      started_at: new Date(end - len * 60_000).toISOString(),
      ended_at: new Date(end).toISOString(),
    });
  });
}

describe("typicalMatchMinutes", () => {
  it("uses the median of today's finished matches", () => {
    expect(typicalMatchMinutes(finishedToday([20, 40, 30]), NOW)).toEqual({ minutes: 30, basis: "today" });
  });

  it("falls back to the format's usual length with too little history", () => {
    expect(typicalMatchMinutes(finishedToday([20]), NOW, 30)).toEqual({ minutes: 20, basis: "format" });
    expect(defaultMatchMinutes(21)).toBe(35);
    expect(defaultMatchMinutes(null)).toBe(30);
  });

  it("ignores walkovers and yesterday's matches", () => {
    const yesterday = view({
      status: "completed",
      started_at: ist("09:00", "2026-12-13"),
      ended_at: ist("09:10", "2026-12-13"),
    });
    const wo = view({ status: "walkover", started_at: ist("08:00"), ended_at: ist("08:01") });
    expect(typicalMatchMinutes([yesterday, wo, ...finishedToday([30, 30])], NOW).basis).toBe("format");
  });
});

describe("estimateStart", () => {
  it("adds the live match's remaining time and each match ahead", () => {
    const live = view({ status: "in_progress", started_at: ist("09:50") }); // 10 min in
    const a = view({ match_number: 1 });
    const mine = view({ match_number: 2 });
    const est = estimateStart(mine, [live, a, mine], finishedToday([30, 30, 30]), NOW)!;
    // 20 min left + 3 changeover, then 30 + 3 for the match ahead → 10:56 → 11:00.
    expect(est.ahead).toBe(2);
    expect(est.basis).toBe("today");
    expect(new Date(est.startAt).toISOString()).toBe(ist("11:00"));
    expect(est.anyMinute).toBe(false);
  });

  it("says any minute now when the court is free and you're next", () => {
    const mine = view({ scheduled_at: ist("09:45") });
    const est = estimateStart(mine, [mine], finishedToday([30, 30, 30], "1"), NOW)!;
    expect(est.ahead).toBe(0);
    expect(est.anyMinute).toBe(true);
  });

  it("never starts a match before its scheduled time", () => {
    const mine = view({ scheduled_at: ist("13:00") });
    const est = estimateStart(mine, [mine], finishedToday([30, 30, 30], "1"), NOW)!;
    expect(new Date(est.startAt).toISOString()).toBe(ist("13:00"));
    expect(est.lateByMin).toBeNull();
  });

  it("reports how far behind schedule the court is running", () => {
    const live = view({ status: "in_progress", started_at: ist("09:55") });
    const mine = view({ scheduled_at: ist("10:00") });
    const est = estimateStart(mine, [live, mine], finishedToday([40, 40, 40]), NOW)!;
    // 35 min left + 3 → 10:38 → 10:40, scheduled 10:00.
    expect(est.lateByMin).toBe(40);
  });

  it("stays quiet for another day's match or a court not used today", () => {
    const tomorrow = view({ scheduled_at: ist("10:00", "2026-12-15") });
    expect(estimateStart(tomorrow, [tomorrow], [], NOW)).toBeNull();
    const noTime = view();
    expect(estimateStart(noTime, [noTime], [], NOW)).toBeNull();
  });

  it("needs a court and a waiting match", () => {
    const noCourt = view({ court_number: null, scheduled_at: ist("10:30") });
    expect(estimateStart(noCourt, [noCourt], [], NOW)).toBeNull();
    const live = view({ status: "in_progress", started_at: ist("09:50") });
    expect(estimateStart(live, [live], [], NOW)).toBeNull();
  });
});
