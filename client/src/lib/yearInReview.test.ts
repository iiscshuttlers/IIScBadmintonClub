import { describe, expect, it } from "vitest";
import type { ArchivedTournament } from "@/data/tournamentArchive";
import type { MatchRow, MatchView } from "@/lib/matchView";
import type { RankChangeRow } from "@/lib/rankChanges";
import {
  archiveEventsForYear,
  buildYearViews,
  computeYearInReview,
  featuredReviewYear,
  isTeamFinalTie,
  parseReviewYear,
  photoThumbUrl,
  photosForYear,
  reviewDateText,
  tournamentYear,
  tournamentsInYear,
  upsetsFrom,
  yearClimbers,
  yearReviewPath,
  type TournamentRow,
} from "@/lib/yearInReview";

let n = 0;
function m(p: {
  t?: string;
  round?: string;
  a?: [string, string[], number?];
  b?: [string, string[], number?];
  winner?: 0 | 1;
  games?: Array<[number, number]>;
  state?: MatchView["state"];
  discipline?: MatchView["discipline"];
  started?: string | null;
  ended?: string | null;
  tieId?: string | null;
}): MatchView {
  const [al, aIds, aSeed] = p.a ?? ["Asha", ["a"]];
  const [bl, bIds, bSeed] = p.b ?? ["Bala", ["b"]];
  const w = p.winner ?? 0;
  const state = p.state ?? "completed";
  const decided = state === "completed" || state === "walkover";
  const discipline = p.discipline === undefined ? "MS" : p.discipline;
  return {
    id: `m${++n}`,
    tournamentId: p.t ?? "t1",
    discipline,
    categoryLabel: discipline === "MS" ? "Men's Singles" : discipline === "XD" ? "Mixed Doubles" : "Open",
    roundName: p.round ?? "Round 1",
    round: 1,
    matchNumber: n,
    matchCode: null,
    rubberLabel: null,
    tieId: p.tieId ?? null,
    sides: [
      { label: al, playerIds: aIds, seed: aSeed ?? null, isWinner: decided && w === 0, isTbd: false, isBye: /\bbye\b/i.test(al) },
      { label: bl, playerIds: bIds, seed: bSeed ?? null, isWinner: decided && w === 1, isTbd: false, isBye: /\bbye\b/i.test(bl) },
    ],
    state,
    statusLabel: "",
    games: state === "walkover" ? [] : (p.games ?? [[21, 15], [21, 17]]).map(([side1, side2]) => ({ side1, side2 })),
    scoreText: null,
    court: null,
    scheduledAt: null,
    startedAt: p.started ?? null,
    endedAt: p.ended ?? null,
    nextMatchCode: null,
  };
}

const T = (id: string, extra: Partial<TournamentRow> = {}): TournamentRow => ({
  id,
  name: `Cup ${id}`,
  start_date: "2026-03-10",
  end_date: "2026-03-12",
  status: "completed",
  ...extra,
});

describe("review year and entry point", () => {
  it("features this year in December and last year in January (IST)", () => {
    expect(featuredReviewYear("2026-12-15T10:00:00Z")).toBe(2026);
    expect(featuredReviewYear("2027-01-20T10:00:00Z")).toBe(2026);
    expect(featuredReviewYear("2026-06-01T10:00:00Z")).toBeNull();
    // 30 Nov 19:00 UTC is already 1 Dec in IST.
    expect(featuredReviewYear("2026-11-30T19:00:00Z")).toBe(2026);
    // 31 Jan 19:00 UTC is 1 Feb in IST.
    expect(featuredReviewYear("2027-01-31T19:00:00Z")).toBeNull();
  });

  it("reads the year from the URL and falls back to the current IST year", () => {
    const now = "2026-12-15T10:00:00Z";
    expect(parseReviewYear("2025", now)).toBe(2025);
    expect(parseReviewYear(undefined, now)).toBe(2026);
    expect(parseReviewYear("abc", now)).toBe(2026);
    expect(parseReviewYear("2031", now)).toBe(2026);
    expect(parseReviewYear("1999", now)).toBe(2026);
    expect(yearReviewPath(2025)).toBe("/club/review/2025");
  });
});

describe("tournaments of the year", () => {
  it("uses the IST start day for the year", () => {
    expect(tournamentYear({ start_date: "2026-01-01", end_date: null })).toBe(2026);
    // 31 Dec 19:00 UTC = 1 Jan 00:30 IST.
    expect(tournamentYear({ start_date: "2025-12-31T19:00:00Z", end_date: null })).toBe(2026);
    expect(tournamentYear({ start_date: null, end_date: null, year: 2025 })).toBe(2025);
    expect(tournamentYear({ start_date: null, end_date: null })).toBeNull();
  });

  it("never lists drafts, trashed or cancelled tournaments", () => {
    const rows = [
      T("ok"),
      T("draft", { status: "draft" }),
      T("bin", { status: "deleted" }),
      T("off", { status: "cancelled" }),
      T("old", { start_date: "2025-05-01", end_date: "2025-05-02" }),
    ];
    expect(tournamentsInYear(rows, 2026).map((t) => t.id)).toEqual(["ok"]);
  });

  it("adds archive events the database doesn't hold", () => {
    const archive = [
      { id: "a1", slug: "farewell", name: "Farewell Cup 2026", startDate: "2026-05-09", status: "completed" },
      { id: "a2", slug: "dup", name: "Cup T1", startDate: "2026", status: "completed" },
      { id: "a3", slug: "old", name: "Old", startDate: "2025-12", status: "completed" },
    ] as ArchivedTournament[];
    const out = archiveEventsForYear(archive, 2026, [{ id: "t1", name: "cup t1" }]);
    expect(out.map((a) => a.id)).toEqual(["a1"]);
  });

  it("formats full, month-only and year-only dates", () => {
    expect(reviewDateText({ startDate: "2026-10-16", endDate: "2026-10-18" })).toBe("16–18 Oct 2026");
    expect(reviewDateText({ startDate: "2025-12", endDate: null })).toBe("December 2025");
    expect(reviewDateText({ startDate: "2026", endDate: null })).toBeNull();
  });
});

describe("computeYearInReview", () => {
  const base = { year: 2026, today: "2026-12-15" };

  it("counts played matches, players, games and points; byes, walkovers and forfeits don't count", () => {
    const views = [
      m({ games: [[21, 10], [21, 12]] }),
      m({ a: ["Chitra & Divya", ["c", "d"]], b: ["Esha & Farah", ["e", "f"]], discipline: "XD", games: [[21, 19], [19, 21], [21, 18]] }),
      m({ b: ["BYE", []] }),
      m({ state: "walkover" }),
      m({ games: [[21, 0], [21, 0]] }), // forfeit typed in as a score
      m({ state: "live" }),
    ];
    const r = computeYearInReview({ ...base, tournaments: [T("t1")], views });
    expect(r.headline).toEqual({ tournaments: 1, matches: 2, players: 6, games: 5, points: 21 + 10 + 21 + 12 + 40 + 40 + 39 });
    expect(r.tournaments[0]).toMatchObject({ id: "t1", matches: 2, source: "db" });
    expect(r.empty).toBe(false);
  });

  it("leaves out upcoming tournaments without results and matches of other tournaments", () => {
    const r = computeYearInReview({
      ...base,
      tournaments: [T("t1"), T("soon", { start_date: "2026-12-28", end_date: "2026-12-29" }), T("draft", { status: "draft" })],
      views: [m({}), m({ t: "draft" })],
    });
    expect(r.tournaments.map((t) => t.id)).toEqual(["t1"]);
    expect(r.headline.matches).toBe(1);
  });

  it("is empty when nothing was recorded", () => {
    const r = computeYearInReview({ ...base, tournaments: [], views: [] });
    expect(r.empty).toBe(true);
    expect(r.champions).toEqual([]);
    expect(r.upsets).toEqual([]);
    expect(r.climbers).toEqual([]);
    expect(r.mostMatches).toEqual([]);
    expect(r.longestMatches).toEqual([]);
  });

  it("names each category's champion and runner-up from its final", () => {
    const views = [
      m({ round: "Final", a: ["Asha", ["a"]], b: ["Bala", ["b"]], winner: 1 }),
      m({ round: "Semifinal", a: ["Asha", ["a"]], b: ["Chitra", ["c"]] }),
      m({ round: "Quarter Final", a: ["Asha", ["a"]], b: ["Divya", ["d"]] }),
      m({ round: "Final", discipline: "XD", a: ["C & D", ["c", "d"]], b: ["E & F", ["e", "f"]], state: "walkover" }),
      m({ round: "Final", tieId: "tie1", a: ["G", ["g"]], b: ["H", ["h"]] }), // a rubber, not a category final
      m({ round: "Final", state: "scheduled" }),
    ];
    const r = computeYearInReview({
      ...base,
      tournaments: [T("t1")],
      views,
      teamFinals: [{ tournamentId: "t1", winner: "Smashers", runnerUp: "Drop Shots" }],
    });
    expect(r.champions).toHaveLength(1);
    const rows = r.champions[0].rows;
    expect(rows.map((x) => [x.category, x.winner.label, x.runnerUp?.label, x.walkover])).toEqual([
      ["Men's Singles", "Bala", "Asha", false],
      ["Mixed Doubles", "C & D", "E & F", true],
      ["Team event", "Smashers", "Drop Shots", false],
    ]);
    expect(rows[0].matchId).toBe(views[0].id);
    expect(rows[2].matchId).toBeNull();
  });

  it("takes archive champions from the published results", () => {
    const archive = [
      {
        id: "farewell",
        slug: "farewell-match",
        name: "Farewell 2026",
        startDate: "2026-05-09",
        status: "completed",
        winners: [{ category: "Men's Singles", winner: "Jalaj" }],
      },
      { id: "spectrum", slug: "spectrum", name: "Spectrum 2026", startDate: "2026", status: "completed", podium: ["UG", "CeNSE", "ECE"] },
    ] as ArchivedTournament[];
    const r = computeYearInReview({ ...base, tournaments: [T("t1")], archive, views: [m({})] });
    expect(r.tournaments.map((t) => t.id)).toEqual(["t1", "farewell", "spectrum"]);
    expect(r.champions.map((c) => [c.tournament.id, c.rows[0].winner.label, c.rows[0].runnerUp?.label ?? null])).toEqual([
      ["farewell", "Jalaj", null],
      ["spectrum", "UG", "CeNSE"],
    ]);
    expect(r.headline.tournaments).toBe(3);
  });

  it("finds the most matches played and the longest timed match", () => {
    const views = [
      m({ started: "2026-03-10T04:00:00Z", ended: "2026-03-10T04:40:00Z" }),
      m({ b: ["Chitra", ["c"]], started: "2026-03-10T05:00:00Z", ended: "2026-03-10T06:05:00Z" }),
      m({ a: ["Bala", ["b"]], b: ["Chitra", ["c"]], winner: 1 }),
      m({ state: "walkover", started: "2026-03-10T05:00:00Z", ended: "2026-03-10T07:00:00Z" }),
      // Closed the next morning: not a trusted duration.
      m({ started: "2026-03-10T12:00:00Z", ended: "2026-03-11T03:00:00Z" }),
    ];
    const r = computeYearInReview({ ...base, tournaments: [T("t1")], views });
    expect(r.mostMatches.map((p) => [p.playerId, p.matches, p.wins])).toEqual([
      ["a", 3, 3],
      ["b", 3, 0],
      ["c", 2, 1],
    ]);
    expect(r.mostMatches[0].fallbackName).toBe("Asha");
    expect(r.longestMatches).toHaveLength(1);
    expect(r.longestMatches[0]).toMatchObject({ matchId: views[1].id, value: 65, tournamentName: "Cup t1" });
  });
});

describe("upsets", () => {
  it("lists seeded losses by the size of the gap; walkovers and byes never count", () => {
    const views = [
      m({ a: ["Asha", ["a"], 1], b: ["Bala", ["b"], 4], winner: 1 }), // 4 beat 1: gap 3
      m({ a: ["Chitra", ["c"], 2], b: ["Divya", ["d"]], winner: 1 }), // unseeded beat 2: gap 97
      m({ a: ["Esha", ["e"], 1], b: ["Farah", ["f"]], winner: 1, state: "walkover" }),
      m({ a: ["Gita", ["g"], 3], b: ["Hema", ["h"], 1], winner: 1 }), // favourite won
      m({ a: ["Indu", ["i"], 25], b: ["Jaya", ["j"]], winner: 1 }), // below the top 20
    ];
    const out = upsetsFrom(views, () => "Open");
    expect(out.map((u) => [u.sides[u.winner].label, u.value])).toEqual([
      ["Divya", 97],
      ["Bala", 3],
    ]);
    expect(out[0].sides[0].seed).toBe(2);
    expect(out[0].tournamentName).toBe("Open");
  });

  it("gives the score from the winner's side", () => {
    const [u] = upsetsFrom([m({ a: ["Asha", ["a"], 1], b: ["Bala", ["b"]], winner: 1, games: [[17, 21], [24, 26]] })], () => "");
    expect(u.detail).toBe("Men's Singles · Round 1 · 21–17, 26–24");
  });

  it("reads seeds per tournament when building views", () => {
    const row = (id: string, t: string): MatchRow => ({
      id,
      tournament_id: t,
      category: "MS",
      match_code: "MS_R1_01",
      round: 1,
      round_name: "Round 1",
      match_number: 1,
      team1_label: "Asha",
      team2_label: "Bala",
      player1_id: "a",
      player2_id: "b",
      player3_id: null,
      player4_id: null,
      court_number: null,
      status: "completed",
      score: "21-10, 21-12",
      sets_history: null,
      scheduled_at: null,
      started_at: null,
      ended_at: null,
      winner_side: 2,
      advances_to_match: null,
      rubber_label: null,
      tie_id: null,
    });
    // Four entries publish two seeds (lib/seeding); only t1 seeded Asha.
    const entries = ["a", "x", "y", "z"].map((id, i) => ({
      tournament_id: "t1",
      category: "MS",
      player_id: id,
      partner_id: null,
      seed: id === "a" ? 1 : i === 1 ? 2 : null,
    }));
    const views = buildYearViews([row("m1", "t1"), row("m2", "t2")], entries);
    expect(views[0].sides[0].seed).toBe(1);
    expect(views[1].sides[0].seed).toBeNull();
    expect(upsetsFrom(views, () => "")).toHaveLength(1);
  });
});

describe("climbers", () => {
  const rc = (t: string, start: string, player: string, before: number | null, after: number | null): RankChangeRow => ({
    tournament_id: t,
    tournament_name: t,
    start_date: start,
    end_date: start,
    player_id: player,
    rank_before: before,
    rank_after: after,
  });

  it("compares the rank before the year's first rated tournament with the rank after its last", () => {
    const rows = [
      rc("t1", "2026-03-01", "a", 10, 7),
      rc("t2", "2026-09-01", "a", 7, 3),
      rc("t1", "2026-03-01", "b", 4, 6),
      rc("t2", "2026-09-01", "c", null, 2), // new in the rankings: no start rank
      rc("t2", "2026-09-01", "d", 9, null), // dropped out
      rc("t2", "2026-09-01", "e", 12, 8),
      rc("old", "2025-11-01", "a", 30, 10), // another year
    ];
    expect(yearClimbers(rows, ["t1", "t2"])).toEqual([
      { playerId: "a", from: 10, to: 3, up: 7 },
      { playerId: "e", from: 12, to: 8, up: 4 },
    ]);
  });

  it("is empty when the rank-change data isn't there", () => {
    expect(yearClimbers([], ["t1"])).toEqual([]);
  });
});

describe("photos and team finals", () => {
  it("picks albums of the year, skips hidden photos and mixes albums", () => {
    const items = [
      { url: "u1", title: "A", category: "Tournaments", subfolder: "Farewell-2026" },
      { url: "u2", title: "B", category: "Tournaments", subfolder: "Farewell-2026" },
      { url: "u3", title: "C", category: "Tournaments", subfolder: "Farewell-2026", hidden: true },
      { url: "u4", title: "D", category: "Tournaments", subfolder: "Staff Cup" },
      { url: "u5", title: "E", category: "Tournaments", subfolder: "BPL-2024" },
      { url: "u6", title: "F", category: "Tournaments", subfolder: "Album 20261" },
      { url: "", title: "G", category: "Tournaments", subfolder: "Farewell-2026" },
    ];
    const out = photosForYear(items, 2026, ["Staff Cup"], 3);
    expect(out.map((p) => p.url)).toEqual(["u1", "u4", "u2"]);
    expect(out[1].album).toBe("Staff Cup");
    expect(photosForYear(items, 2025)).toEqual([]);
  });

  it("asks Cloudinary for a small tile and leaves other URLs alone", () => {
    expect(photoThumbUrl("https://res.cloudinary.com/x/image/upload/f_auto,q_auto/v1/gallery/a.jpg")).toBe(
      "https://res.cloudinary.com/x/image/upload/f_auto,q_auto,c_limit,w_600/v1/gallery/a.jpg",
    );
    expect(photoThumbUrl("https://res.cloudinary.com/x/image/upload/v1/a.jpg", 400)).toBe(
      "https://res.cloudinary.com/x/image/upload/f_auto,q_auto,c_limit,w_400/v1/a.jpg",
    );
    expect(photoThumbUrl("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
  });

  it("recognises team final ties", () => {
    expect(isTeamFinalTie("Championship Grand Final", "FINAL")).toBe(true);
    expect(isTeamFinalTie("Final", null)).toBe(true);
    expect(isTeamFinalTie("Semifinal 1", "SF_01")).toBe(false);
    expect(isTeamFinalTie("Quarter Final", "QF_1")).toBe(false);
    expect(isTeamFinalTie("3rd Place Playoff", "3RD_PLACE")).toBe(false);
  });
});
