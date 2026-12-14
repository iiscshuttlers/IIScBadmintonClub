import { describe, expect, it } from "vitest";
import { toMatchView, type MatchRow } from "./matchView";
import { rescheduleImpact } from "./rescheduleImpact";

let n = 0;
const row = (over: Partial<MatchRow> = {}): MatchRow => ({
  id: `m${++n}`,
  tournament_id: "t1",
  category: "MS",
  match_code: `MS_R1_${n}`,
  round: 1,
  round_name: "Round 1",
  match_number: n,
  team1_label: `A${n}`,
  team2_label: `B${n}`,
  player1_id: `a${n}`,
  player2_id: `b${n}`,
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
  ...over,
});
const v = (over: Partial<MatchRow> = {}) => toMatchView(row(over));
const ist = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00+05:30`).toISOString();
const rules = { minRestMinutes: 15, matchMinutes: 30 };

describe("rescheduleImpact", () => {
  it("finds a court clash at the new time", () => {
    const me = v({ scheduled_at: ist("10:00") });
    const other = v({ scheduled_at: ist("16:15"), court_number: "C1" });
    const items = rescheduleImpact(me, ist("16:00"), null, [me, other], rules);
    expect(items).toHaveLength(1);
    expect(items[0].kinds).toEqual(["court"]);
    expect(items[0].reasons[0]).toContain("Also on Court 1");
  });

  it("checks the new court when the officials pick another one", () => {
    const me = v({ scheduled_at: ist("10:00") });
    const onTwo = v({ scheduled_at: ist("16:00"), court_number: "2" });
    expect(rescheduleImpact(me, ist("16:00"), null, [me, onTwo], rules)).toHaveLength(0);
    expect(rescheduleImpact(me, ist("16:00"), "Court 2", [me, onTwo], rules)[0].kinds).toEqual(["court"]);
  });

  it("flags a player's other match without enough rest", () => {
    const me = v({ scheduled_at: ist("10:00"), player1_id: "asha", team1_label: "Asha" });
    const mixed = v({ scheduled_at: ist("16:40"), court_number: "3", category: "XD", player3_id: "asha", team1_label: "Asha & Dev" });
    const items = rescheduleImpact(me, ist("16:00"), null, [me, mixed], rules);
    expect(items[0].kinds).toEqual(["player"]);
    expect(items[0].reasons[0]).toContain("Asha & Dev also play at");
  });

  it("flags the next-round match the winner would miss", () => {
    const final = v({ match_code: "MS_F_1", scheduled_at: ist("17:00"), court_number: "2" });
    const me = v({ scheduled_at: ist("10:00"), advances_to_match: "MS_F_1" });
    const items = rescheduleImpact(me, ist("16:40"), null, [me, final], rules);
    expect(items[0].kinds).toEqual(["next-round"]);
  });

  it("flags an unplayed earlier round that decides a side", () => {
    const me = v({ match_code: "MS_SF_1", scheduled_at: ist("18:00") });
    const qf = v({ scheduled_at: ist("15:30"), court_number: "4", advances_to_match: "MS_SF_1" });
    const done = v({ status: "completed", court_number: "4", advances_to_match: "MS_SF_1" });
    const items = rescheduleImpact(me, ist("15:45"), null, [me, qf, done], rules);
    expect(items.map((i) => i.matchId)).toEqual([qf.id]);
    expect(items[0].kinds).toEqual(["earlier-round"]);
  });

  it("is empty when nothing is touched", () => {
    const me = v({ scheduled_at: ist("10:00") });
    const far = v({ scheduled_at: ist("19:00") });
    expect(rescheduleImpact(me, ist("16:00"), null, [me, far], rules)).toEqual([]);
  });
});
