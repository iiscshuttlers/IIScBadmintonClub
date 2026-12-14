import { describe, expect, it } from "vitest";
import {
  buildTournamentRecap,
  compareFinish,
  parseRecapPlayer,
  partnerFrom,
  recapHeadline,
  tournamentRecapPath,
  type RecapMatchRow,
  type RecapTournament,
} from "@/lib/tournamentRecap";

const T: RecapTournament = { id: "t1", name: "Open 2026", start_date: "2026-08-10", status: "completed", format_family: "KNOCKOUT" };
const ME = "11111111-1111-4111-8111-111111111111";

let n = 0;
function row(p: Partial<RecapMatchRow> & { a?: [string, ...string[]]; b?: [string, ...string[]]; la?: string; lb?: string }): RecapMatchRow {
  const [p1 = null, p3 = null] = p.a ?? ["x"];
  const [p2 = null, p4 = null] = p.b ?? ["y"];
  n += 1;
  return {
    id: `m${n}`,
    tournament_id: "t1",
    category: "MS",
    match_code: `MS_R1_${n}`,
    round: 1,
    round_name: "Round 1",
    match_number: n,
    team1_label: p.la ?? "Side A",
    team2_label: p.lb ?? "Side B",
    player1_id: p1,
    player2_id: p2,
    player3_id: p3,
    player4_id: p4,
    court_number: null,
    status: "completed",
    score: null,
    sets_history: ["21-15", "21-17"],
    scheduled_at: null,
    started_at: null,
    ended_at: null,
    winner_side: 1,
    advances_to_match: "MS_F_1",
    advances_to_match_loser: null,
    rubber_label: null,
    tie_id: null,
    video_url: null,
    ...p,
  };
}

describe("recap paths", () => {
  it("builds and parses the recap link", () => {
    expect(tournamentRecapPath("t1")).toBe("/tournaments/t1/recap");
    expect(tournamentRecapPath("t1", ME)).toBe(`/tournaments/t1/recap?player=${ME}`);
    expect(parseRecapPlayer(`?player=${ME}`)).toBe(ME);
    expect(parseRecapPlayer("?player=not-an-id")).toBeNull();
    expect(parseRecapPlayer("")).toBeNull();
  });
});

describe("buildTournamentRecap", () => {
  const rows: RecapMatchRow[] = [
    // MS: bye, then a win in the semi, then a loss in the final.
    row({ match_code: "MS_R1_1", round: 1, a: [ME], b: ["bye"], lb: "BYE", la: "Me", status: "walkover", sets_history: null }),
    row({ match_code: "MS_SF_1", round: 2, round_name: "Semi-Final", a: ["p2"], b: [ME], la: "Pat", lb: "Me", winner_side: 2, sets_history: ["15-21", "21-19", "18-21"] }),
    row({ match_code: "MS_SF_2", round: 2, round_name: "Semi-Final", a: ["q"], b: ["r"] }),
    row({
      match_code: "MS_F_1",
      round: 3,
      round_name: "Final",
      a: ["q"],
      b: [ME],
      la: "Quinn",
      lb: "Me",
      winner_side: 1,
      advances_to_match: null,
      video_url: "https://youtu.be/abcdefghijk?t=42",
    }),
    // MD: lost in the quarter-final with a partner.
    row({ category: "MD", match_code: "MD_QF_1", round: 1, round_name: "Quarter-Final", a: [ME, "pp"], b: ["s", "t"], la: "Me & Partner", lb: "S & T", winner_side: 2, advances_to_match: "MD_SF_1" }),
    row({ category: "MD", match_code: "MD_F_1", round: 3, round_name: "Final", a: ["s", "t"], b: ["u", "v"], advances_to_match: null }),
  ];

  it("lists matches, finishes, points and videos", () => {
    const recap = buildTournamentRecap({ tournament: T, rows, playerId: ME });
    expect(recap.played).toBe(true);
    expect(recap.wins).toBe(1);
    expect(recap.losses).toBe(2);
    expect(recap.events.map((e) => [e.label, e.finish.label, e.certificate])).toEqual([
      ["Men's Singles", "Runner-up", "runnerUp"],
      ["Men's Doubles", "Quarter-Final", null],
    ]);
    const ms = recap.events[0];
    // The bye isn't a match.
    expect(ms.matches.map((m) => [m.roundName, m.result, m.score])).toEqual([
      ["Semi-Final", "won", "21–15, 19–21, 21–18"],
      ["Final", "lost", "15–21, 17–21"],
    ]);
    expect(ms.sideLabel).toBe("Me");
    // MS: 5 + 10 (semi; the bye doesn't count) + 10 runner-up; MD: 5.
    expect(recap.points?.points).toBe(30);
    expect(ms.points?.points).toBe(25);
    expect(recap.seasonYear).toBe(2026);
    expect(recap.videos).toEqual([{ matchId: ms.matches[1].id, videoId: "abcdefghijk", start: 42, title: "Men's Singles · Final" }]);
    expect(recap.best).toEqual({ finish: { kind: "runnerUp", label: "Runner-up" }, event: "Men's Singles" });
    expect(recapHeadline(recap)).toBe("Runner-up in Men's Singles · 1 win, 2 losses");
  });

  it("names a semi-final loss and a title", () => {
    const semi = buildTournamentRecap({ tournament: T, rows, playerId: "p2" });
    expect(semi.events[0].finish).toEqual({ kind: "semi", label: "Semi-final" });
    const champ = buildTournamentRecap({ tournament: T, rows, playerId: "q" });
    expect(champ.events[0]).toMatchObject({ finish: { kind: "winner" }, certificate: "winner", sideLabel: "Quinn" });
    expect(champ.points?.points).toBe(5 + 20 + 25);
  });

  it("reads a 3rd-place match and an event still in progress", () => {
    const third = buildTournamentRecap({
      tournament: T,
      rows: [
        row({ match_code: "MS_SF_1", round: 2, round_name: "Semi-Final", a: [ME], b: ["z"], winner_side: 2 }),
        row({ match_code: "MS_3RD_01", round: 2, match_number: 99, round_name: "3rd Place Playoff", a: [ME], b: ["w"], advances_to_match: null }),
      ],
      playerId: ME,
    });
    expect(third.events[0].finish.label).toBe("Third place");
    const live = buildTournamentRecap({
      tournament: { ...T, status: "active" },
      rows: [row({ a: [ME], b: ["z"], status: "scheduled", winner_side: null, sets_history: null })],
      playerId: ME,
    });
    expect(live.events[0].finish.kind).toBe("playing");
    expect(live.events[0].matches[0].result).toBeNull();
  });

  it("gives no season points for a team tournament and groups rubbers", () => {
    const team = buildTournamentRecap({
      tournament: { ...T, format_family: "TEAM" },
      rows: [row({ tie_id: "tie1", category: null, rubber_label: "MS1", a: [ME], b: ["z"] })],
      playerId: ME,
    });
    expect(team.points).toBeNull();
    expect(team.seasonYear).toBeNull();
    expect(team.events).toHaveLength(1);
    expect(team.events[0]).toMatchObject({ label: "Team event", team: true, certificate: null });
    expect(team.best).toBeNull();
    expect(team.wins).toBe(1);
  });

  it("reports the rank change when the tournament was rated", () => {
    const recap = buildTournamentRecap({
      tournament: T,
      rows,
      playerId: ME,
      rankChanges: [
        { tournament_id: "t1", tournament_name: "Open", start_date: null, end_date: null, player_id: ME, rank_before: 12, rank_after: 7 },
        { tournament_id: "t0", tournament_name: "Old", start_date: null, end_date: null, player_id: ME, rank_before: 15, rank_after: 12 },
      ],
    });
    expect(recap.rankChange).toEqual({ before: 12, after: 7, change: 5 });
    expect(buildTournamentRecap({ tournament: T, rows, playerId: ME }).rankChange).toBeNull();
  });

  it("is empty for someone who didn't play", () => {
    const recap = buildTournamentRecap({ tournament: T, rows, playerId: "nobody" });
    expect(recap.played).toBe(false);
    expect(recap.best).toBeNull();
    expect(recap.points?.points).toBe(0);
  });
});

describe("helpers", () => {
  it("finds the partner in a pair label", () => {
    expect(partnerFrom("Asha Rao & Bala K", "Asha Rao")).toBe("Bala K");
    expect(partnerFrom("Asha & Bala K", "Asha Rao")).toBe("Bala K");
    expect(partnerFrom("Asha", "Asha")).toBeNull();
    expect(partnerFrom("Chen & Dev", "Asha")).toBeNull();
  });

  it("orders finishes best first", () => {
    expect(compareFinish({ kind: "winner", label: "" }, { kind: "runnerUp", label: "" })).toBeLessThan(0);
    expect(compareFinish({ kind: "round", label: "", depth: 1 }, { kind: "round", label: "", depth: 3 })).toBeGreaterThan(0);
  });
});
