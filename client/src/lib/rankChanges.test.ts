import { describe, expect, it } from "vitest";
import { climbersFor, rankHistoryFor, type RankChangeRow } from "@/lib/rankChanges";
import { titleCounts } from "@/lib/playerTitles";
import { withClimbers, RANKINGS_HREF, type AutoAnnouncement } from "@/lib/autoAnnouncements";
import { orderGroups } from "@/components/events/LiveMatchSchedule";

const row = (p: Partial<RankChangeRow>): RankChangeRow => ({
  tournament_id: "t1",
  tournament_name: "Staff Tournament",
  start_date: "2026-12-04",
  end_date: "2026-12-05",
  player_id: "p",
  rank_before: null,
  rank_after: null,
  ...p,
});

describe("climbersFor", () => {
  it("lists the biggest risers of one tournament, best rank breaking ties", () => {
    const rows = [
      row({ player_id: "a", rank_before: 9, rank_after: 4 }), // +5
      row({ player_id: "b", rank_before: 6, rank_after: 3 }), // +3
      row({ player_id: "c", rank_before: 8, rank_after: 5 }), // +3, worse rank than b
      row({ player_id: "d", rank_before: 2, rank_after: 2 }), // no change
      row({ player_id: "e", rank_before: 3, rank_after: 7 }), // dropped
      row({ player_id: "f", rank_before: null, rank_after: 1 }), // new: no "before"
      row({ tournament_id: "t2", player_id: "g", rank_before: 20, rank_after: 1 }), // other tournament
    ];
    expect(climbersFor(rows, "t1")).toEqual([
      { playerId: "a", up: 5, rank: 4 },
      { playerId: "b", up: 3, rank: 3 },
      { playerId: "c", up: 3, rank: 5 },
    ]);
    expect(climbersFor(rows, "t1", 1)).toHaveLength(1);
    expect(climbersFor(rows, "none")).toEqual([]);
  });
});

describe("rankHistoryFor", () => {
  it("gives one player's rank after each tournament, oldest first", () => {
    const rows = [
      row({ tournament_id: "t2", tournament_name: "Inter-dept", start_date: "2027-02-10", end_date: "2027-02-11", player_id: "p", rank_before: 5, rank_after: 3 }),
      row({ tournament_id: "t1", player_id: "p", rank_before: 8, rank_after: 5 }),
      row({ tournament_id: "t1", player_id: "q", rank_before: 1, rank_after: 1 }),
    ];
    expect(rankHistoryFor(rows, "p")).toEqual([
      { tournamentId: "t1", tournamentName: "Staff Tournament", date: "2026-12-05", rank: 5, change: 3 },
      { tournamentId: "t2", tournamentName: "Inter-dept", date: "2027-02-11", rank: 3, change: 2 },
    ]);
  });
  it("keeps a drop out of the list, and skips tournaments where the player was never ranked", () => {
    const rows = [
      row({ player_id: "p", rank_before: 4, rank_after: null }),
      row({ tournament_id: "t2", player_id: "p", rank_before: null, rank_after: null }),
    ];
    expect(rankHistoryFor(rows, "p")).toEqual([
      { tournamentId: "t1", tournamentName: "Staff Tournament", date: "2026-12-05", rank: null, change: null },
    ]);
  });
});

describe("titleCounts", () => {
  const final = (p: Record<string, unknown>) => ({ round_name: "Final", winner_side: 1, ...p });
  it("counts finals won, split into singles, doubles and mixed", () => {
    const matches = [
      final({ category: "MS", player1_id: "me", player2_id: "x" }),
      final({ category: "MD", player1_id: "y", player3_id: "me", player2_id: "a", player4_id: "b" }),
      final({ category: "XD", winner_side: 2, player1_id: "a", player2_id: "me" }),
      final({ category: "MS", winner_side: 2, player1_id: "me", player2_id: "x" }), // lost
      { round_name: "Semi Final", category: "MS", winner_side: 1, player1_id: "me" }, // not a final
      { match_code: "WD_F_1", category: "Women's Doubles", winner_side: 1, player1_id: "me" }, // final by code
    ];
    expect(titleCounts(matches, "me")).toEqual({ overall: 4, singles: 1, doubles: 2, mixed: 1 });
  });
});

describe("withClimbers", () => {
  const post = (stage: AutoAnnouncement["stage"]): AutoAnnouncement => ({
    key: `tournament:t1:${stage}`,
    tournamentId: "t1",
    stage,
    title: "Results: Staff Tournament",
    date: "2026-12-05",
    category: "tournament",
    lines: [],
    actions: [{ label: "Full results", href: "/tournaments/t1/results", external: false }],
  });
  it("adds climbers and a Rankings button to results posts only", () => {
    const climbers = [{ name: "Asha", up: 5, rank: 4 }];
    const out = withClimbers(post("results"), climbers);
    expect(out.climbers).toEqual(climbers);
    expect(out.actions.map((a) => a.href)).toEqual(["/tournaments/t1/results", RANKINGS_HREF]);
    expect(withClimbers(post("underway"), climbers)).toEqual(post("underway"));
    expect(withClimbers(post("results"), [])).toEqual(post("results"));
  });
});

describe("orderGroups (order of play by court)", () => {
  it("keeps events in order, and runs courts 1, 2, 10, named, then unassigned", () => {
    const entries: [string, number][] = [["__no_court__", 0], ["10", 1], ["Centre", 2], ["2", 3], ["1", 4]];
    expect(orderGroups(entries, "court").map(([k]) => k)).toEqual(["1", "2", "10", "Centre", "__no_court__"]);
    expect(orderGroups(entries, "event")).toBe(entries);
  });
});
