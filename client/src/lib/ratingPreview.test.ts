import { describe, expect, it } from "vitest";
import {
  DEFAULT_RATING_CONFIG, formatChange, kFactor, pgRound, previewLine, previewRatingChanges, ratingPool, readRatingConfig,
  type RatedPlayer,
} from "./ratingPreview";

const p = (id: string, elo: number, matches: number, pool: "singles" | "doubles" | "mixed" = "singles"): RatedPlayer => ({
  id,
  [`${pool}_elo`]: elo,
  [`${pool}_matches_played`]: matches,
});

describe("config and K factor (get_k_factor)", () => {
  it("uses the SQL defaults", () => {
    expect(readRatingConfig(null)).toEqual(DEFAULT_RATING_CONFIG);
    expect(readRatingConfig({ k_factor_provisional: "50", tournament_multiplier_club: 1.5 })).toMatchObject({
      kProvisional: 50, kEstablished: 32, tournamentMultiplier: 1.5,
    });
  });
  it("picks K by matches played", () => {
    expect(kFactor(0)).toBe(40);
    expect(kFactor(9)).toBe(40);
    expect(kFactor(10)).toBe(32);
    expect(kFactor(30)).toBe(32);
    expect(kFactor(31)).toBe(24);
  });
});

describe("ratingPool", () => {
  it("follows the server's category checks", () => {
    expect(ratingPool("MS")).toBe("singles");
    expect(ratingPool("Women's Singles")).toBe("singles");
    expect(ratingPool("MD")).toBe("doubles");
    expect(ratingPool("XD")).toBe("mixed");
    // The server reads "Mixed Doubles" as doubles (the "Doubles" check comes first).
    expect(ratingPool("Mixed Doubles")).toBe("doubles");
  });
});

describe("pgRound", () => {
  it("rounds halves away from zero like Postgres", () => {
    expect(pgRound(2.5)).toBe(3);
    expect(pgRound(-2.5)).toBe(-3);
    expect(pgRound(-2.4)).toBe(-2);
  });
});

describe("previewRatingChanges", () => {
  it("even singles match: ±26 for new players (40 × 0.5 × 1.3)", () => {
    const r = previewRatingChanges({
      category: "MS",
      sides: [{ playerId: "a" }, { playerId: "b" }],
      players: [p("a", 1200, 0), p("b", 1200, 0)],
    })!;
    expect(r[0].win).toEqual([26, 26]);
    expect(r[0].lose).toEqual([-26, -26]);
    expect(r[1].win).toEqual([26, 26]);
    expect(r[0].expected).toBeCloseTo(0.5);
  });

  it("the underdog gains more", () => {
    const r = previewRatingChanges({
      category: "MS",
      sides: [{ playerId: "a" }, { playerId: "b" }],
      players: [p("a", 1400, 40), p("b", 1200, 40)],
    })!;
    // expected(a) = 1 / (1 + 10^(-0.5)) ≈ 0.7597; K = 24; T = 1.3
    expect(r[0].win).toEqual([7, 7]); // 24 × 0.2403 × 1.3 = 7.5 → round → 7 (7.497)
    expect(r[0].lose).toEqual([-24, -24]); // 24 × −0.7597 × 1.3 = −23.7
    expect(r[1].win).toEqual([24, 24]);
    expect(r[1].lose).toEqual([-7, -7]);
  });

  it("doubles: sides are pair averages, each player has their own K", () => {
    const r = previewRatingChanges({
      category: "MD",
      sides: [{ playerId: "a", partnerId: "c" }, { playerId: "b", partnerId: "d" }],
      players: [p("a", 1300, 5, "doubles"), p("c", 1100, 50, "doubles"), p("b", 1200, 20, "doubles"), p("d", 1200, 20, "doubles")],
    })!;
    // Both sides average 1200: expected 0.5. K 40 → 26, K 24 → 15.6 → 16, K 32 → 20.8 → 21.
    expect(r[0].win).toEqual([16, 26]);
    expect(r[0].lose).toEqual([-26, -16]);
    expect(r[1].win).toEqual([21, 21]);
    expect(previewLine(r[0])).toBe("Win: about +16 to +26 · Lose: about −16 to −26");
  });

  it("uses the pool's rating and defaults unknown players to 1200 with no matches", () => {
    const r = previewRatingChanges({
      category: "XD",
      sides: [{ playerId: "a", partnerId: "c" }, { playerId: "b", partnerId: "d" }],
      players: [{ id: "a", singles_elo: 2000, mixed_elo: 1200, mixed_matches_played: 0 }],
    })!;
    expect(r[0].win).toEqual([26, 26]);
  });

  it("never takes a rating below 100", () => {
    const r = previewRatingChanges({
      category: "MS",
      sides: [{ playerId: "a" }, { playerId: "b" }],
      players: [p("a", 110, 0), p("b", 110, 0)],
    })!;
    expect(r[0].lose).toEqual([-10, -10]);
  });

  it("is null until both sides have a player", () => {
    expect(previewRatingChanges({ category: "MS", sides: [{ playerId: "a" }, { playerId: null }], players: [] })).toBeNull();
  });

  it("applies the configured tournament multiplier", () => {
    const r = previewRatingChanges({
      category: "MS",
      sides: [{ playerId: "a" }, { playerId: "b" }],
      players: [p("a", 1200, 0), p("b", 1200, 0)],
      config: readRatingConfig({ tournament_multiplier_club: 1 }),
    })!;
    expect(r[0].win).toEqual([20, 20]);
  });
});

describe("formatChange", () => {
  it("shows one number or a range", () => {
    expect(formatChange([12, 12])).toBe("+12");
    expect(formatChange([-9, -9])).toBe("−9");
    expect(formatChange([10, 12])).toBe("+10 to +12");
    expect(formatChange([-10, -8])).toBe("−8 to −10");
    expect(formatChange([0, 0])).toBe("0");
  });
});
