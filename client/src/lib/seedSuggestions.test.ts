import { describe, expect, it } from "vitest";
import {
  playerRating,
  recentResults,
  seedsWereSet,
  suggestSeeds,
  type PastMatch,
  type PlayerRatings,
  type SeedCandidateEntry,
} from "./seedSuggestions";

const NOW = "2026-12-15T10:00:00+05:30";

/** Entries e1..eN with seeds in list order and sign-up times in the same order. */
function entries(n: number, over: Partial<SeedCandidateEntry>[] = []): SeedCandidateEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `e${i + 1}`,
    player_id: `p${i + 1}`,
    partner_id: null,
    display_name: `Player ${i + 1}`,
    seed: i + 1,
    created_at: `2026-12-01T10:${String(i).padStart(2, "0")}:00Z`,
    ...over[i],
  }));
}

const singles = (r: number | null): PlayerRatings => ({ elo_rating: r, singles_elo: r, doubles_elo: null, mixed_elo: null });

function final(over: Partial<PastMatch> & { p1: string; p2: string; winner: 1 | 2 }): PastMatch {
  const { p1, p2, winner, ...rest } = over;
  return {
    tournament_id: "open",
    tournament_name: "Open Tournament 2026",
    date: "2026-08-23T18:00:00+05:30",
    category: "MS",
    round_name: "Final",
    match_code: "MS_F_01",
    status: "completed",
    winner_side: winner,
    player1_id: p1,
    player2_id: p2,
    team1_label: null,
    team2_label: null,
    ...rest,
  };
}

describe("playerRating", () => {
  it("uses the event's rating, else the overall rating, and treats 1200 or empty as no rating", () => {
    expect(playerRating({ singles_elo: 1342, elo_rating: 1300 }, "MS")).toEqual({ value: 1342, overall: false });
    expect(playerRating({ singles_elo: 1200, elo_rating: 1250 }, "MS")).toEqual({ value: 1250, overall: true });
    expect(playerRating({ doubles_elo: 1310, elo_rating: 1280 }, "MD")).toEqual({ value: 1310, overall: false });
    expect(playerRating({ mixed_elo: null, elo_rating: 1200 }, "XD")).toBeNull();
    expect(playerRating(undefined, "MS")).toBeNull();
    // A category with no known event type uses the overall rating as is.
    expect(playerRating({ elo_rating: 1290 }, null)).toEqual({ value: 1290, overall: false });
  });
});

describe("recentResults", () => {
  it("finds champions, runners-up and losing semi-finalists from the last 12 months", () => {
    const res = recentResults(
      [
        final({ p1: "a", p2: "b", winner: 2 }),
        final({ p1: "c", p2: "d", winner: 1, round_name: "Semifinal", match_code: "MS_SF_01" }),
        // Older than a year: ignored.
        final({ p1: "e", p2: "f", winner: 1, date: "2025-11-01T10:00:00+05:30", tournament_id: "old" }),
      ],
      { now: NOW },
    );
    expect(res.b[0].stage).toBe("champion");
    expect(res.a[0].stage).toBe("runnerUp");
    expect(res.d[0].stage).toBe("semi");
    expect(res.c).toBeUndefined(); // semi winner: the final decides their result
    expect(res.e).toBeUndefined();
  });

  it("skips the tournament being seeded, third-place matches, byes, undecided and team rubbers", () => {
    const res = recentResults(
      [
        final({ p1: "a", p2: "b", winner: 1, tournament_id: "this" }),
        final({ p1: "c", p2: "d", winner: 1, round_name: "3rd Place Playoff", match_code: "MS_3RD_01" }),
        final({ p1: "e", p2: null as any, winner: 1, team2_label: "BYE", round_name: "Semifinal", match_code: "MS_SF_02" }),
        final({ p1: "g", p2: "h", winner: 1, status: "scheduled" }),
        final({ p1: "i", p2: "j", winner: 1, round_name: "Quarterfinal", match_code: "MS_QF_01" }),
        { ...final({ p1: "k", p2: "l", winner: 1 }), winner_side: 0 },
      ],
      { now: NOW, excludeTournamentId: "this" },
    );
    expect(Object.keys(res)).toEqual([]);
  });

  it("credits both players of a doubles side and adds the year to a name without one", () => {
    const res = recentResults(
      [
        final({
          p1: "a", p2: "b", winner: 1, player3_id: "a2", player4_id: "b2",
          category: "MD", match_code: "MD_F_01", tournament_name: "Staff Tournament", tournament_id: "staff",
          date: "2026-12-06T17:00:00+05:30",
        }),
      ],
      { now: NOW },
    );
    expect(res.a[0]).toMatchObject({ stage: "champion", tournamentLabel: "Staff Tournament 2026", discipline: "MD" });
    expect(res.a2[0].stage).toBe("champion");
    expect(res.b2[0].stage).toBe("runnerUp");
  });
});

describe("suggestSeeds — singles", () => {
  it("ranks by rating, gives seeds only for the draw size, and explains each entry", () => {
    const list = entries(6);
    const s = suggestSeeds({
      category: "MS",
      isDoubles: false,
      entries: list,
      ratings: { p4: singles(1342), p6: singles(1410), p2: singles(1250) },
      matches: [final({ p1: "p4", p2: "x", winner: 2 })],
      now: NOW,
    });
    expect(s.seedCount).toBe(2);
    expect(s.suggested).toBe(2);
    expect(s.rows.map((r) => r.id)).toEqual(["e6", "e4", "e2", "e1", "e3", "e5"]);
    expect(s.byId.e6).toMatchObject({ seed: 1, reason: "Rating 1,410" });
    expect(s.byId.e4).toMatchObject({ seed: 2, reason: "Rating 1,342 · Runner-up, Open Tournament 2026" });
    // Rated but past the seed count: no seed.
    expect(s.byId.e2.seed).toBeNull();
    expect(s.byId.e1).toMatchObject({ seed: null, noRating: true, reason: "No rating" });
    // Seeds 1–2 are the suggestion; everyone else keeps their order behind them.
    expect(s.seeds).toEqual({ e6: 1, e4: 2, e1: 3, e2: 4, e3: 5, e5: 6 });
    expect(s.moved).toBe(6);
  });

  it("breaks equal ratings with recent results: title, then final, then semi-final", () => {
    const list = entries(4);
    const s = suggestSeeds({
      category: "MS",
      isDoubles: false,
      entries: list,
      ratings: { p1: singles(1300), p2: singles(1300), p3: singles(1300), p4: singles(1300) },
      matches: [
        final({ p1: "p2", p2: "p3", winner: 2 }), // p3 champion, p2 runner-up
        final({ p1: "p4", p2: "z", winner: 2, round_name: "Semifinal", match_code: "MS_SF_01" }), // p4 semi
      ],
      now: NOW,
    });
    expect(s.rows.map((r) => r.id)).toEqual(["e3", "e2", "e4", "e1"]);
    expect(s.byId.e3.reason).toBe("Rating 1,300 · Champion, Open Tournament 2026");
    expect(s.byId.e4.reason).toBe("Rating 1,300 · Semi-finalist, Open Tournament 2026");
  });

  it("puts every rated entry ahead of unrated ones, whatever their results", () => {
    const s = suggestSeeds({
      category: "MS",
      isDoubles: false,
      entries: entries(4),
      ratings: { p2: singles(1210) },
      matches: [final({ p1: "p1", p2: "q", winner: 1, tournament_name: "Staff Tournament 2026", tournament_id: "staff" })],
      now: NOW,
    });
    expect(s.rows.map((r) => r.id).slice(0, 2)).toEqual(["e2", "e1"]);
    // Unrated with a title (results from no-rating tournaments still count) takes the second seed.
    expect(s.byId.e1).toMatchObject({ seed: 2, noRating: true, reason: "No rating · Champion, Staff Tournament 2026" });
  });

  it("suggests fewer seeds when too few entries have a rating or a result", () => {
    const list = entries(5, [{}, {}, { player_id: null, display_name: "Guest Three" }]);
    const s = suggestSeeds({
      category: "MS",
      isDoubles: false,
      entries: list,
      ratings: { p5: singles(1280) },
      matches: [],
      now: NOW,
    });
    expect(s.seedCount).toBe(2);
    expect(s.suggested).toBe(1);
    expect(s.seeds).toEqual({ e5: 1, e1: 2, e2: 3, e3: 4, e4: 5 });
    expect(s.byId.e3.reason).toBe("No rating · no linked account");
  });

  it("has no seeds below 4 entries and changes nothing", () => {
    const s = suggestSeeds({
      category: "MS",
      isDoubles: false,
      entries: entries(3),
      ratings: { p3: singles(1500) },
      matches: [],
      now: NOW,
    });
    expect(s.seedCount).toBe(0);
    expect(s.suggested).toBe(0);
    expect(s.moved).toBe(0);
    expect(s.byId.e3.seed).toBeNull();
  });

  it("names a result from another event and an overall rating", () => {
    const s = suggestSeeds({
      category: "MS",
      isDoubles: false,
      entries: entries(4),
      ratings: { p1: { singles_elo: 1200, elo_rating: 1260 } },
      matches: [final({ p1: "p1", p2: "q", winner: 1, category: "XD", match_code: "XD_F_01" })],
      now: NOW,
    });
    expect(s.byId.e1.reason).toBe("Overall rating 1,260 · Champion in XD, Open Tournament 2026");
  });

  it("never seeds a bye entry and puts it last", () => {
    const list = entries(4, [{}, { player_id: null, display_name: "BYE" }]);
    const s = suggestSeeds({
      category: "MS",
      isDoubles: false,
      entries: list,
      ratings: {},
      matches: [final({ p1: "p3", p2: "p4", winner: 1 })],
      now: NOW,
    });
    expect(s.rows[s.rows.length - 1]).toMatchObject({ id: "e2", isBye: true, seed: null, reason: "Bye entry" });
    expect(s.byId.e3.seed).toBe(1);
    expect(s.byId.e4.seed).toBe(2);
  });
});

describe("suggestSeeds — doubles", () => {
  const pair = (i: number, p: string | null, q: string | null, name: string): SeedCandidateEntry => ({
    id: `d${i}`,
    player_id: p,
    partner_id: q,
    display_name: name,
    seed: i,
    created_at: `2026-12-01T10:0${i}:00Z`,
  });
  const doubles = (r: number | null): PlayerRatings => ({ elo_rating: r, singles_elo: null, doubles_elo: r, mixed_elo: null });

  it("uses the pair's mean rating, or the one rated player's and says so", () => {
    const list = [
      pair(1, "a", "b", "asha rao & bina k"),
      pair(2, "c", "d", "Chitra & Divya"),
      pair(3, "e", null, "Esha & Guest Partner"),
      pair(4, "g", "h", "Gita & Hema"),
    ];
    const s = suggestSeeds({
      category: "WD",
      isDoubles: true,
      entries: list,
      ratings: { a: doubles(1300), b: doubles(1385), c: doubles(1290), e: doubles(1360) },
      matches: [],
      now: NOW,
    });
    expect(s.byId.d1).toMatchObject({ rating: 1343, reason: "Pair rating 1,343" });
    expect(s.byId.d3).toMatchObject({ rating: 1360, reason: "Rating 1,360, Esha only" });
    expect(s.byId.d2.reason).toBe("Rating 1,290, Chitra only");
    expect(s.byId.d4).toMatchObject({ noRating: true, reason: "No rating" });
    expect(s.rows.map((r) => r.id)).toEqual(["d3", "d1", "d2", "d4"]);
    expect(s.seeds).toEqual({ d3: 1, d1: 2, d2: 3, d4: 4 });
  });

  it("shows a result once for a pair that won it together, and names the player otherwise", () => {
    const list = [
      pair(1, "a", "b", "Asha & Bina"),
      pair(2, "c", "d", "Chitra & Divya"),
      pair(3, "e", "f", "Esha & Fatima"),
      pair(4, "g", "h", "Gita & Hema"),
    ];
    const s = suggestSeeds({
      category: "WD",
      isDoubles: true,
      entries: list,
      ratings: {},
      matches: [
        final({ p1: "a", p2: "y", player3_id: "b", player4_id: "z", winner: 1, category: "WD", match_code: "WD_F_01" }),
        final({ p1: "d", p2: "q", winner: 2, category: "WS", match_code: "WS_F_01" }),
      ],
      now: NOW,
    });
    expect(s.byId.d1.reason).toBe("No rating · Champion, Open Tournament 2026");
    expect(s.byId.d2.reason).toBe("No rating · Divya: Runner-up in WS, Open Tournament 2026");
    expect(s.rows.map((r) => r.id).slice(0, 2)).toEqual(["d1", "d2"]);
  });
});

describe("seedsWereSet", () => {
  it("is false for sign-up order or no seeds, true for seeds set by hand", () => {
    const list = entries(4);
    expect(seedsWereSet(list)).toBe(false);
    expect(seedsWereSet(list.map((e) => ({ ...e, seed: null })))).toBe(false);
    expect(seedsWereSet(list.map((e, i) => ({ ...e, seed: [2, 1, 3, 4][i] })))).toBe(true);
    // Without sign-up times it can't tell, so it asks.
    expect(seedsWereSet(list.map((e) => ({ ...e, created_at: null })))).toBe(true);
  });
});
