import { describe, expect, it } from "vitest";
import { generateSingleElimBracket } from "./bracketGenerator";
import {
  categoryPodium,
  ceremonyCategoryLabel,
  ceremonyPodiums,
  ceremonySteps,
  findFinal,
  medalCertificates,
  podiumTiers,
  splitPair,
  type CeremonyMatch,
} from "./ceremony";

function match(over: Partial<CeremonyMatch>): CeremonyMatch {
  return {
    category: "MS",
    match_code: null,
    round: 1,
    round_name: null,
    match_number: 1,
    status: "scheduled",
    winner_side: null,
    team1_label: null,
    team2_label: null,
    advances_to_match: null,
    advances_to_match_loser: null,
    tie_id: null,
    ...over,
  };
}

const done = (winner: 1 | 2) => ({ status: "completed", winner_side: winner });

/** A 4-player knockout as the draw generator makes it. */
function fourDraw(category: string, thirdPlace: boolean): CeremonyMatch[] {
  const people = ["A", "B", "C", "D"].map((n, i) => ({ playerId: `${category}${n}`, partnerId: null, displayName: `${category} ${n}`, seed: i + 1 }));
  return generateSingleElimBracket(people, category, "t1", thirdPlace).map((r) => ({ ...r, status: "scheduled", winner_side: null }));
}

function play(rows: CeremonyMatch[], code: string, winner: 1 | 2, sides?: [string, string]) {
  const m = rows.find((r) => r.match_code === code)!;
  Object.assign(m, done(winner));
  if (sides) [m.team1_label, m.team2_label] = sides;
}

describe("finding the final", () => {
  it("prefers the match named Final", () => {
    const rows = fourDraw("MS", true);
    expect(findFinal(rows)?.match_code).toBe("MS_F_01");
  });

  it("falls back to the last match that feeds nothing, never the 3rd-place match", () => {
    const rows = [
      match({ match_code: "X_1", round: 1, advances_to_match: "X_2" }),
      match({ match_code: "X_2", round: 2 }),
      match({ match_code: "X_3RD_01", round: 2, round_name: "3rd Place Playoff", match_number: 99 }),
    ];
    expect(findFinal(rows)?.match_code).toBe("X_2");
  });
});

describe("medals for a category", () => {
  it("gives bronze to both semi-final losers when there is no 3rd-place match", () => {
    const rows = fourDraw("MS", false);
    const [sf1, sf2] = rows.filter((r) => r.round === 1);
    play(rows, sf1.match_code!, 1);
    play(rows, sf2.match_code!, 2);
    play(rows, "MS_F_01", 2, [sf1.team1_label!, sf2.team2_label!]);
    const p = categoryPodium("MS", rows);
    expect(p.gold).toBe(sf2.team2_label);
    expect(p.silver).toBe(sf1.team1_label);
    expect(p.bronze).toEqual([sf1.team2_label, sf2.team1_label]);
    expect(p.label).toBe("Men's Singles");
  });

  it("gives bronze to the 3rd-place winner only", () => {
    const rows = fourDraw("WS", true);
    const [sf1, sf2] = rows.filter((r) => r.round_name === "Semifinal");
    play(rows, sf1.match_code!, 1);
    play(rows, sf2.match_code!, 1);
    play(rows, "WS_3RD_01", 2, [sf1.team2_label!, sf2.team2_label!]);
    const p = categoryPodium("WS", rows);
    expect(p.bronze).toEqual([sf2.team2_label]);
    expect(p.gold).toBeNull(); // final not played yet
  });

  it("waits for an unplayed 3rd-place match instead of using the semis", () => {
    const rows = fourDraw("WS", true);
    rows.filter((r) => r.round_name === "Semifinal").forEach((r) => Object.assign(r, done(1)));
    expect(categoryPodium("WS", rows).bronze).toEqual([]);
  });

  it("never gives a medal to a bye or an empty slot", () => {
    const rows = [
      match({ match_code: "MS_SF_01", round: 1, round_name: "Semifinal", advances_to_match: "MS_F_01", team1_label: "Asha", team2_label: "BYE", ...done(1) }),
      match({ match_code: "MS_SF_02", round: 1, round_name: "Semifinal", match_number: 2, advances_to_match: "MS_F_01", team1_label: "Bina", team2_label: "Chitra", ...done(1) }),
      match({ match_code: "MS_F_01", round: 2, round_name: "Final", team1_label: "Asha", team2_label: "Bina", ...done(1) }),
    ];
    expect(categoryPodium("MS", rows)).toMatchObject({ gold: "Asha", silver: "Bina", bronze: ["Chitra"] });
  });

  it("finds the semi-finals by name when the rows don't say what they feed", () => {
    const rows = [
      match({ match_code: "MS_SF_01", round_name: "Semifinal", team1_label: "Asha", team2_label: "Dev", ...done(1) }),
      match({ match_code: "MS_SF_02", round_name: "Semifinal", match_number: 2, team1_label: "Bina", team2_label: "Esha", ...done(1) }),
      match({ match_code: "MS_F_01", round: 2, round_name: "Final", team1_label: "Asha", team2_label: "Bina" }),
    ];
    expect(categoryPodium("MS", rows)).toMatchObject({ gold: null, silver: null, bronze: ["Dev", "Esha"] });
  });

  it("counts a walkover final", () => {
    const rows = [match({ match_code: "MS_F_01", round_name: "Final", team1_label: "Asha", team2_label: "Bina", status: "walkover", winner_side: 2 })];
    expect(categoryPodium("MS", rows)).toMatchObject({ gold: "Bina", silver: "Asha" });
  });
});

describe("the ceremony", () => {
  const finalOf = (category: string, a: string, b: string, winner: 1 | 2) =>
    match({ category, match_code: `${category}_F_01`, round_name: "Final", team1_label: a, team2_label: b, ...done(winner) });

  it("orders categories MS, WS, MD, WD, XD, others after; skips team rubbers and empty categories", () => {
    const podiums = ceremonyPodiums([
      finalOf("XD", "P & Q", "R & S", 1),
      finalOf("Open", "X", "Y", 1),
      finalOf("MS", "A", "B", 2),
      match({ category: "WS", match_code: "WS_F_01", round_name: "Final" }),
      { ...finalOf("MD", "T1", "T2", 1), tie_id: "tie-1" },
    ]);
    expect(podiums.map((p) => p.category)).toEqual(["MS", "XD", "Open"]);
    expect(ceremonyCategoryLabel("xd")).toBe("Mixed Doubles");
  });

  it("reveals bronze, then silver, then gold, category by category", () => {
    const podiums = [
      { category: "MS", label: "Men's Singles", gold: "A", silver: "B", bronze: ["C", "D"] },
      { category: "WS", label: "Women's Singles", gold: "E", silver: "F", bronze: [] },
    ];
    expect(podiumTiers(podiums[1])).toEqual(["silver", "gold"]);
    expect(ceremonySteps(podiums)).toEqual([
      { kind: "category", podium: 0, shown: [] },
      { kind: "category", podium: 0, shown: ["bronze"] },
      { kind: "category", podium: 0, shown: ["bronze", "silver"] },
      { kind: "category", podium: 0, shown: ["bronze", "silver", "gold"] },
      { kind: "category", podium: 1, shown: [] },
      { kind: "category", podium: 1, shown: ["silver"] },
      { kind: "category", podium: 1, shown: ["silver", "gold"] },
      { kind: "end" },
    ]);
    expect(ceremonySteps([])).toEqual([{ kind: "end" }]);
  });

  it("makes one certificate per medal winner, each partner of a pair included", () => {
    expect(splitPair("Asha & Ravi")).toEqual(["Asha", "Ravi"]);
    expect(splitPair("Tom&Jerry")).toEqual(["Tom&Jerry"]);
    const certs = medalCertificates([
      { category: "XD", label: "Mixed Doubles", gold: "Asha & Ravi", silver: "Bina & Sam", bronze: ["Chitra & Dev"] },
      { category: "MS", label: "Men's Singles", gold: "Ravi", silver: null, bronze: ["Eshan", "Eshan"] },
    ]);
    expect(certs).toEqual([
      { recipient: "Asha", placement: "winner", category: "XD" },
      { recipient: "Ravi", placement: "winner", category: "XD" },
      { recipient: "Bina", placement: "runnerUp", category: "XD" },
      { recipient: "Sam", placement: "runnerUp", category: "XD" },
      { recipient: "Chitra", placement: "third", category: "XD" },
      { recipient: "Dev", placement: "third", category: "XD" },
      { recipient: "Ravi", placement: "winner", category: "MS" },
      { recipient: "Eshan", placement: "third", category: "MS" },
    ]);
  });
});
