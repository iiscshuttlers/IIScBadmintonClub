import { describe, expect, it } from "vitest";
import { competitorKeys, planCourtFill, type FillMatch } from "./courtFill";

const T0 = new Date("2026-12-06T09:00:00+05:30");
const at = (min: number) => new Date(T0.getTime() + min * 60_000).toISOString();
let n = 0;
const m = (over: Partial<FillMatch>): FillMatch => ({
  id: `m${++n}`,
  category: "MS",
  round: 1,
  match_number: n,
  status: "scheduled",
  team1_label: `A${n}`,
  team2_label: `B${n}`,
  court_number: null,
  scheduled_at: null,
  ...over,
});
const opts = { courts: ["1", "2"], start: T0, estimatedMinutes: 30, minRestMinutes: 15 };
const mins = (d: Date) => (d.getTime() - T0.getTime()) / 60_000;

describe("planCourtFill", () => {
  it("fills courts in waves, earliest round and match first", () => {
    const ms = [m({ round: 2, match_number: 1 }), m({ match_number: 3 }), m({ match_number: 1 }), m({ match_number: 2 })];
    const plan = planCourtFill(ms, opts);
    expect(plan.map((d) => [ms.find((x) => x.id === d.matchId)!.match_number, d.court, mins(d.start)])).toEqual([
      [1, "1", 0], [2, "2", 0], [3, "1", 30], [1, "2", 30],
    ]);
  });

  it("skips matches still waiting on a result, bye walkovers and ones already scheduled", () => {
    const ms = [
      m({ team1_label: "Winner of MS_RD1_01" }),
      m({ team2_label: "Buffer Player", player1_id: "p" }),
      m({ court_number: "1", scheduled_at: at(0) }),
      m({}),
    ];
    const plan = planCourtFill(ms, opts);
    expect(plan.map((d) => d.matchId)).toEqual([ms[3].id]);
    // Court 1 is busy with the already-scheduled match, so court 2 takes it.
    expect(plan[0].court).toBe("2");
  });

  it("gives a player their rest before the next match, by name when there is no account", () => {
    const ms = [
      m({ team1_label: "Ravi & Kiran", team2_label: "Om & Jay" }),
      m({ team1_label: "Kiran & Dev", team2_label: "Sam & Raj", round: 1 }),
    ];
    const plan = planCourtFill(ms, opts);
    expect(mins(plan[0].start)).toBe(0);
    expect(mins(plan[1].start)).toBe(45); // 30 min match + 15 min rest for Kiran
  });

  it("drafts nothing without courts", () => {
    expect(planCourtFill([m({})], { ...opts, courts: [" "] })).toEqual([]);
  });
});

describe("competitorKeys", () => {
  it("uses account ids when present, else the names on the label", () => {
    expect(competitorKeys(m({ player1_id: "p1", player3_id: "p3" }), 1)).toEqual(["id:p1", "id:p3"]);
    expect(competitorKeys(m({ team2_label: "Asha Rao / Bina Iyer" }), 2)).toEqual(["name:asha rao", "name:bina iyer"]);
  });
});
