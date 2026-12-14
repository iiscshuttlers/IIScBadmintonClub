import { describe, expect, it } from "vitest";
import {
  computeSeasonAwards,
  newcomers,
  parseSeasonAwardsStore,
  spiritPickFor,
  withSpiritPick,
} from "@/lib/seasonAwards";
import type { SeasonStanding } from "@/lib/seasonRace";

const st = (id: string, points: number, extra: Partial<SeasonStanding> = {}): SeasonStanding => ({
  player_id: id,
  full_name: `Player ${id.toUpperCase()}`,
  avatar_url: null,
  points,
  wins: 0,
  titles: 0,
  finals: 0,
  entries: 1,
  tournaments: 1,
  ...extra,
});

const standings = [
  st("a", 120, { wins: 6, titles: 2 }),
  st("b", 95, { wins: 8, titles: 0 }),
  st("c", 60, { wins: 3 }),
  st("d", 40, { wins: 2 }),
  st("z", 0),
];

describe("computeSeasonAwards", () => {
  it("names Player of the Year, Best Newcomer, Most Wins, Most Improved and Spirit", () => {
    const awards = computeSeasonAwards({
      standings,
      earlierPlayerIds: ["a", "b"],
      climbers: [
        { playerId: "d", from: 20, to: 9, up: 11 },
        { playerId: "c", from: 10, to: 4, up: 6 },
      ],
      spirit: { player_id: "q", name: "Quinn", note: "Ran the scoring desk all year" },
    });
    expect(awards.map((a) => [a.id, a.winners.map((w) => w.playerId), a.stat])).toEqual([
      ["player", ["a"], "120 points"],
      ["newcomer", ["c"], "60 points in a first season"],
      ["wins", ["b"], "8 wins"],
      ["improved", ["d"], "#20 → #9 in the club ranking"],
      ["spirit", ["q"], "Chosen by the club"],
    ]);
    expect(awards.find((a) => a.id === "spirit")?.note).toBe("Ran the scoring desk all year");
    expect(awards.find((a) => a.id === "spirit")?.winners[0].name).toBe("Quinn");
  });

  it("leaves out Best Newcomer without earlier seasons and Most Improved without rank history", () => {
    const ids = computeSeasonAwards({ standings, earlierPlayerIds: null }).map((a) => a.id);
    expect(ids).toEqual(["player", "wins"]);
  });

  it("shares an award only when every tie-break is level", () => {
    const tied = [st("a", 50, { wins: 3, titles: 1 }), st("b", 50, { wins: 3, titles: 1 }), st("c", 50, { wins: 2, titles: 1 })];
    const poy = computeSeasonAwards({ standings: tied, earlierPlayerIds: null })[0];
    expect(poy.winners.map((w) => w.playerId)).toEqual(["a", "b"]);
    // Most Wins: level on wins, then points decides.
    const wins = computeSeasonAwards({
      standings: [st("a", 50, { wins: 4 }), st("b", 70, { wins: 4 })],
      earlierPlayerIds: null,
    }).find((a) => a.id === "wins");
    expect(wins?.winners.map((w) => w.playerId)).toEqual(["b"]);
  });

  it("gives nothing for a season with no points", () => {
    expect(computeSeasonAwards({ standings: [st("z", 0)], earlierPlayerIds: [] })).toEqual([]);
  });

  it("names a climber who isn't in the standings from nameOf", () => {
    const improved = computeSeasonAwards({
      standings: [],
      earlierPlayerIds: null,
      climbers: [{ playerId: "x", from: 5, to: 2, up: 3 }],
      nameOf: (id) => (id === "x" ? "Xavier" : undefined),
    });
    expect(improved[0]).toMatchObject({ id: "improved", winners: [{ playerId: "x", name: "Xavier" }] });
  });
});

describe("newcomers", () => {
  it("keeps players never seen in an earlier year", () => {
    expect(newcomers(standings, ["a", "c"]).map((s) => s.player_id)).toEqual(["b", "d", "z"]);
  });
});

describe("season_awards store", () => {
  it("parses only well-formed years and picks", () => {
    const store = parseSeasonAwardsStore({
      "2025": { spirit: { player_id: "p1", name: " Asha ", note: "x".repeat(200) } },
      "2026": { spirit: { name: "no id" }, other: 1 },
      nope: { spirit: { player_id: "p2" } },
    });
    expect(spiritPickFor(store, 2025)).toEqual({ player_id: "p1", name: "Asha", note: "x".repeat(140) });
    expect(spiritPickFor(store, 2026)).toBeNull();
    expect(store["2026"]).toEqual({ other: 1 });
    expect(Object.keys(store)).toEqual(["2025", "2026"]);
    expect(parseSeasonAwardsStore("junk")).toEqual({});
  });

  it("sets and clears one year without touching the others", () => {
    const store = parseSeasonAwardsStore({ "2025": { spirit: { player_id: "p1", name: "Asha" } }, "2026": { other: 1 } });
    const set = withSpiritPick(store, 2026, { player_id: "p2", name: "Bala", note: "" });
    expect(set["2026"]).toEqual({ other: 1, spirit: { player_id: "p2", name: "Bala", note: null } });
    expect(set["2025"]).toEqual(store["2025"]);
    const cleared = withSpiritPick(set, 2025, null);
    expect(cleared["2025"]).toBeUndefined();
    expect(cleared["2026"]?.spirit?.player_id).toBe("p2");
  });
});
