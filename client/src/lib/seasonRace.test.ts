import { describe, expect, it } from "vitest";
import {
  countsForSeason,
  finalMatchByCategory,
  normalizeStandings,
  pickSeasonYear,
  rankStandings,
  seasonRacePath,
  seasonRows,
  seasonYears,
  tournamentSeasonPoints,
  type SeasonMatchRow,
  type SeasonStanding,
} from "@/lib/seasonRace";

let n = 0;
function row(p: Partial<SeasonMatchRow> & { a?: string[]; b?: string[] }): SeasonMatchRow {
  const [p1 = null, p3 = null] = p.a ?? ["a"];
  const [p2 = null, p4 = null] = p.b ?? ["b"];
  n += 1;
  return {
    category: "MS",
    match_code: `MS_R1_${n}`,
    round: 1,
    match_number: n,
    team1_label: "Side A",
    team2_label: "Side B",
    player1_id: p1,
    player3_id: p3,
    player2_id: p2,
    player4_id: p4,
    status: "completed",
    winner_side: 1,
    advances_to_match: "MS_F_1",
    advances_to_match_loser: null,
    tie_id: null,
    ...p,
  };
}

const st = (id: string, points: number, extra: Partial<SeasonStanding> = {}): SeasonStanding => ({
  player_id: id,
  full_name: id.toUpperCase(),
  avatar_url: null,
  points,
  wins: 0,
  titles: 0,
  finals: 0,
  entries: 1,
  tournaments: 1,
  ...extra,
});

describe("normalizeStandings", () => {
  it("coerces numbers and drops rows without a player id", () => {
    expect(
      normalizeStandings([
        { player_id: "p1", full_name: "Asha", avatar_url: null, points: "40", wins: 2, titles: 1, finals: 1, entries: 1, tournaments: 1 },
        { full_name: "nobody" },
        null,
      ]),
    ).toEqual([
      { player_id: "p1", full_name: "Asha", avatar_url: null, points: 40, wins: 2, titles: 1, finals: 1, entries: 1, tournaments: 1 },
    ]);
    expect(normalizeStandings(null)).toEqual([]);
  });
});

describe("rankStandings", () => {
  it("orders by points, titles, wins and shares ranks only when all three are level", () => {
    const ranked = rankStandings([
      st("c", 30, { wins: 1 }),
      st("a", 50),
      st("b", 30, { wins: 1 }),
      st("d", 30, { wins: 2 }),
      st("e", 10),
    ]);
    expect(ranked.map((r) => [r.player_id, r.rank])).toEqual([
      ["a", 1],
      ["d", 2],
      ["b", 3],
      ["c", 3],
      ["e", 5],
    ]);
  });
});

describe("season years", () => {
  it("lists counting years up to now, newest first, always with the current year", () => {
    expect(
      seasonYears(
        [
          { start_date: "2025-08-10", status: "completed" },
          { start_date: "2024-03-01", status: "archived" },
          { start_date: "2023-03-01", status: "draft" },
          { start_date: "2022-03-01", status: "completed", format_family: "TEAM" },
          { start_date: "2027-01-05", status: "upcoming" },
          { start_date: null, status: "completed" },
        ],
        2026,
      ),
    ).toEqual([2026, 2025, 2024]);
  });

  it("picks the year from the URL when listed, else the newest", () => {
    expect(pickSeasonYear("2025", [2026, 2025])).toBe(2025);
    expect(pickSeasonYear("1999", [2026, 2025])).toBe(2026);
    expect(pickSeasonYear(null, [])).toBeNull();
  });

  it("counts only active, completed and archived individual tournaments", () => {
    expect(countsForSeason({ start_date: "2026-01-01", status: "active" })).toBe(true);
    expect(countsForSeason({ start_date: "2026-01-01", status: "upcoming" })).toBe(false);
    expect(countsForSeason({ start_date: "2026-01-01", status: "completed", format_family: "team" })).toBe(false);
  });

  it("links to the season view", () => {
    expect(seasonRacePath(2025)).toBe("/players?tab=rankings&view=season&season=2025");
    expect(seasonRacePath()).toBe("/players?tab=rankings&view=season");
  });
});

describe("tournamentSeasonPoints", () => {
  // MS: a beats b (SF), c beats d (SF), a beats c (F). MD: a+e lose to f+g in the final.
  const rows: SeasonMatchRow[] = [
    row({ match_code: "MS_SF_1", round: 2, a: ["a"], b: ["b"], winner_side: 1 }),
    row({ match_code: "MS_SF_2", round: 2, a: ["c"], b: ["d"], winner_side: 1 }),
    row({ match_code: "MS_F_1", round: 3, a: ["a"], b: ["c"], winner_side: 1, advances_to_match: null }),
    row({ category: "MD", match_code: "MD_F_1", round: 1, a: ["a", "e"], b: ["f", "g"], winner_side: 2, advances_to_match: null }),
    // A bye never counts, even as a walkover "win".
    row({ match_code: "MS_R1_9", a: ["a"], b: [], team2_label: "BYE", status: "walkover", winner_side: 1 }),
    // Team rubbers don't count.
    row({ category: "Team", tie_id: "tie1", a: ["a"], b: ["z"], winner_side: 1, advances_to_match: null }),
  ];

  it("gives 5 per event, 10 per win, +25 title, +10 runner-up", () => {
    const p = tournamentSeasonPoints(rows, "a");
    expect(p.entries).toBe(2);
    expect(p.wins).toBe(2);
    expect(p.titles).toBe(1);
    expect(p.finals).toBe(2);
    // MS: 5 + 20 + 25 = 50; MD: 5 + 0 + 10 = 15
    expect(p.points).toBe(65);
    expect(p.events.find((e) => e.category === "MD")).toMatchObject({ runnerUp: true, title: false, points: 15 });
  });

  it("scores the runner-up and an early loser", () => {
    expect(tournamentSeasonPoints(rows, "c").points).toBe(5 + 10 + 10);
    expect(tournamentSeasonPoints(rows, "d").points).toBe(5);
    expect(tournamentSeasonPoints(rows, "nobody").points).toBe(0);
  });

  it("counts walkovers between real sides as wins", () => {
    const wo = [row({ a: ["x"], b: ["y"], status: "walkover", winner_side: 2 })];
    expect(tournamentSeasonPoints(wo, "y").wins).toBe(1);
  });

  it("skips the 3rd-place match and undecided rows when finding the final", () => {
    const finals = finalMatchByCategory(
      seasonRows([
        row({ match_code: "MS_3RD_01", round: 2, match_number: 99, advances_to_match: null }),
        row({ match_code: "MS_F_1", round: 3, advances_to_match: null, status: "scheduled", winner_side: null }),
        row({ match_code: "MS_SF_1", round: 2, advances_to_match: "MS_F_1" }),
      ]),
    );
    expect(finals.size).toBe(0);
  });

  it("takes the highest round, then match number, as the final", () => {
    const finals = finalMatchByCategory([
      row({ match_code: "X1", round: 1, match_number: 5, advances_to_match: null }),
      row({ match_code: "X2", round: null, match_number: 9, advances_to_match: null }),
      row({ match_code: "X3", round: 2, match_number: 1, advances_to_match: null }),
    ]);
    expect(finals.get("MS")?.match_code).toBe("X3");
  });
});
