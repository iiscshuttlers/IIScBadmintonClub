import { describe, it, expect } from "vitest";
import {
  generateRepechageBracket,
  planRepechage,
  standardDrawOrder,
  isRepechageDraw,
  isRepechageEarlyStage,
  friendlySlotLabel,
  defaultRepechageStageRules,
  isByeEntry,
} from "./repechageBracket";
import type { BracketParticipant, TournamentMatchInsert } from "./bracketGenerator";

/**
 * The organisers' three Staff Tournament sheets (Matches tab), as structure
 * only: "stage|sideA|sideB" per match in sheet order M1, M2, …, where S7 is
 * seed 7, W12 the winner of M12 and L9 the loser of M9.
 */
const SHEETS: Record<string, { n: number; matches: string }> = {
  XD19: { n: 19, matches: "Round 1|S2|S19 ; Round 1|S3|S18 ; Round 1|S4|S17 ; Round 1|S5|S16 ; Round 1|S6|S15 ; Round 1|S7|S14 ; Round 1|S8|S13 ; Round 1|S9|S12 ; Round 1|S10|S11 ; Repechage|L1|L8 ; Repechage|L2|L7 ; Repechage|L3|L6 ; Repechage|L4|L5 ; Play-in|W1|W13 ; Play-in|W2|W12 ; Play-in|W3|W11 ; Play-in|W4|W10 ; Play-in|W5|L9 ; Play-in|W6|W9 ; Play-in|W7|W8 ; Quarter-final|S1|W20 ; Quarter-final|W16|W17 ; Quarter-final|W14|W19 ; Quarter-final|W15|W18 ; Semi-final|W21|W22 ; Semi-final|W23|W24 ; Final|W25|W26 ; 3rd place|L25|L26" },
  MD21: { n: 21, matches: "Round 1|S2|S21 ; Round 1|S3|S20 ; Round 1|S4|S19 ; Round 1|S5|S18 ; Round 1|S6|S17 ; Round 1|S7|S16 ; Round 1|S8|S15 ; Round 1|S9|S14 ; Round 1|S10|S13 ; Round 1|S11|S12 ; Repechage|L1|L10 ; Repechage|L2|L9 ; Repechage|L3|L8 ; Repechage|L4|L7 ; Repechage|L5|L6 ; Round of 16|S1|W15 ; Round of 16|W7|W8 ; Round of 16|W3|W12 ; Round of 16|W4|W11 ; Round of 16|W1|W14 ; Round of 16|W6|W9 ; Round of 16|W2|W13 ; Round of 16|W5|W10 ; Quarter-final|W16|W17 ; Quarter-final|W18|W19 ; Quarter-final|W20|W21 ; Quarter-final|W22|W23 ; Semi-final|W24|W25 ; Semi-final|W26|W27 ; Final|W28|W29 ; 3rd place|L28|L29" },
  MS42: { n: 42, matches: "Round 1|S1|S42 ; Round 1|S2|S41 ; Round 1|S3|S40 ; Round 1|S4|S39 ; Round 1|S5|S38 ; Round 1|S6|S37 ; Round 1|S7|S36 ; Round 1|S8|S35 ; Round 1|S9|S34 ; Round 1|S10|S33 ; Round 1|S11|S32 ; Round 1|S12|S31 ; Round 1|S13|S30 ; Round 1|S14|S29 ; Round 1|S15|S28 ; Round 1|S16|S27 ; Round 1|S17|S26 ; Round 1|S18|S25 ; Round 1|S19|S24 ; Round 1|S20|S23 ; Round 1|S21|S22 ; Repechage|L1|L20 ; Repechage|L2|L19 ; Repechage|L3|L18 ; Repechage|L4|L17 ; Repechage|L5|L16 ; Repechage|L6|L15 ; Repechage|L7|L14 ; Repechage|L8|L13 ; Repechage|L9|L12 ; Repechage|L10|L11 ; Round of 32|W1|W31 ; Round of 32|W16|W17 ; Round of 32|W8|W24 ; Round of 32|W9|W23 ; Round of 32|W4|W28 ; Round of 32|W13|W20 ; Round of 32|W5|W27 ; Round of 32|W12|W21 ; Round of 32|W2|W30 ; Round of 32|W15|W18 ; Round of 32|W7|W25 ; Round of 32|W10|W22 ; Round of 32|W3|W29 ; Round of 32|W14|W19 ; Round of 32|W6|W26 ; Round of 32|W11|L21 ; Round of 16|W32|W33 ; Round of 16|W34|W35 ; Round of 16|W36|W37 ; Round of 16|W38|W39 ; Round of 16|W40|W41 ; Round of 16|W42|W43 ; Round of 16|W44|W45 ; Round of 16|W46|W47 ; Quarter-final|W48|W49 ; Quarter-final|W50|W51 ; Quarter-final|W52|W53 ; Quarter-final|W54|W55 ; Semi-final|W56|W57 ; Semi-final|W58|W59 ; Final|W60|W61 ; 3rd place|L60|L61" },
};

const entrants = (n: number): BracketParticipant[] =>
  Array.from({ length: n }, (_, i) => ({ playerId: null, partnerId: null, displayName: `Seed ${i + 1}`, seed: i + 1 }));

const stageOf = (name: string) =>
  name.toLowerCase().replace(/-/g, "").replace(/ playoff$/, "");

/** Our rows in the sheet's notation. */
function asSheet(rows: TournamentMatchInsert[]): string[] {
  const index = new Map(rows.map((r, i) => [r.match_code, i + 1]));
  const side = (label: string) => {
    const m = /^(Winner|Loser) of (.+)$/.exec(label);
    if (m) return `${m[1][0]}${index.get(m[2])}`;
    return `S${label.replace("Seed ", "")}`;
  };
  return rows.map((r) => `${stageOf(r.round_name)}|${side(r.team1_label)}|${side(r.team2_label)}`);
}

describe("generateRepechageBracket matches the organisers' sheets", () => {
  for (const [name, sheet] of Object.entries(SHEETS)) {
    it(`${name}: every match and every link`, () => {
      const rows = generateRepechageBracket(entrants(sheet.n), "XX", "t1", true);
      const expected = sheet.matches.split(" ; ").map((m) => {
        const [stage, a, b] = m.split("|");
        return `${stageOf(stage)}|${a}|${b}`;
      });
      expect(asSheet(rows)).toEqual(expected);
    });
  }
});

describe("generateRepechageBracket wiring", () => {
  const rows = generateRepechageBracket(entrants(19), "XD", "t1", true);
  const byCode = new Map(rows.map((r) => [r.match_code, r]));

  it("sends every placeholder's source match to that exact slot", () => {
    for (const r of rows) {
      ([[r.team1_label, 1], [r.team2_label, 2]] as const).forEach(([label, pos]) => {
        const m = /^(Winner|Loser) of (.+)$/.exec(label);
        if (!m) return;
        const src = byCode.get(m[2])!;
        if (m[1] === "Winner") {
          expect(src.advances_to_match).toBe(r.match_code);
          expect(src.advances_to_position).toBe(pos);
        } else {
          expect(src.advances_to_match_loser).toBe(r.match_code);
          expect(src.advances_to_position_loser).toBe(pos);
        }
      });
    }
  });

  it("leaves only the final and the 3rd place playoff without a next match", () => {
    const ends = rows.filter((r) => !r.advances_to_match).map((r) => r.match_code);
    expect(ends).toEqual(["XD_F_01", "XD_3RD_01"]);
  });

  it("routes every Round 1 loser somewhere (repechage or the knockout)", () => {
    expect(rows.filter((r) => r.round === 1).every((r) => r.advances_to_match_loser)).toBe(true);
  });

  it("uses the codes and names the rest of the app keys on", () => {
    expect(byCode.get("XD_RD1_01")!.round_name).toBe("Round 1");
    expect(byCode.get("XD_REP_01")!.round_name).toBe("Repechage");
    expect(byCode.get("XD_PI_01")!.round_name).toBe("Play-in");
    expect(byCode.get("XD_QF_01")!.round_name).toBe("Quarterfinal");
    expect(byCode.get("XD_F_01")!.round_name).toBe("Final");
    const third = byCode.get("XD_3RD_01")!;
    expect(third.match_number).toBe(99);
    expect(third.round).toBe(byCode.get("XD_SF_01")!.round);
  });

  it("numbers stages in order with no gaps", () => {
    expect([...new Set(rows.map((r) => r.round))]).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("carries player ids onto the matches an entry starts in", () => {
    const people = entrants(5).map((p, i) => ({ ...p, playerId: `p${i + 1}`, partnerId: `q${i + 1}` }));
    const r = generateRepechageBracket(people, "MD", "t1");
    // 5 entries: seed 1 bye, then 2 v 5 and 3 v 4.
    expect(r[0]).toMatchObject({ player1_id: "p2", player3_id: "q2", player2_id: "p5", player4_id: "q5" });
    const seedOneMatch = r.find((m) => m.team1_label === "Seed 1" || m.team2_label === "Seed 1")!;
    expect(seedOneMatch.round_name).not.toBe("Round 1");
    expect([seedOneMatch.player1_id, seedOneMatch.player2_id]).toContain("p1");
  });

  it("orders by seed, keeping the given order for ties", () => {
    const people = entrants(4).reverse().map((p, i) => ({ ...p, seed: 99, originalIndex: i, displayName: `E${i}` }));
    const r = generateRepechageBracket(people, "MS", "t1");
    expect([r[0].team1_label, r[0].team2_label]).toEqual(["E0", "E3"]);
  });
});

describe("planRepechage", () => {
  it("refuses draws under four entries", () => {
    expect(planRepechage(3)).toBeNull();
    expect(generateRepechageBracket(entrants(3), "MS", "t1")).toEqual([]);
  });

  it("matches the sheets' match counts", () => {
    expect(planRepechage(19)!.totalMatches + 1).toBe(28);
    expect(planRepechage(21)!.totalMatches + 1).toBe(31);
    expect(planRepechage(42)!.totalMatches + 1).toBe(63);
  });

  it("builds a valid, fully linked draw for every size from 4 to 64", () => {
    for (let n = 4; n <= 64; n++) {
      const plan = planRepechage(n)!;
      const rows = generateRepechageBracket(entrants(n), "MS", "t1");
      expect(rows).toHaveLength(plan.totalMatches);
      expect(new Set(rows.map((r) => r.match_code)).size).toBe(rows.length);
      // Every entry appears exactly once in the opening matches.
      const placed = rows.flatMap((r) => [r.team1_label, r.team2_label]).filter((l) => l.startsWith("Seed "));
      expect(new Set(placed).size).toBe(n);
      expect(placed).toHaveLength(n);
      // Every match feeds exactly one slot with its winner, except the final.
      const fed = rows.flatMap((r) => [r.team1_label, r.team2_label]).filter((l) => l.startsWith("Winner of "));
      expect(fed).toHaveLength(rows.length - 1);
    }
  });
});

describe("helpers", () => {
  it("standardDrawOrder", () => {
    expect(standardDrawOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(standardDrawOrder(16)).toEqual([1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11]);
  });

  it("tells repechage draws and their early stages apart", () => {
    const rows = generateRepechageBracket(entrants(8), "MS", "t1");
    expect(isRepechageDraw(rows)).toBe(true);
    expect(isRepechageDraw([{ match_code: "MS_R1_01" }, { match_code: "MS_F_01" }])).toBe(false);
    expect(rows.filter(isRepechageEarlyStage).map((r) => r.round_name)).toEqual(
      expect.arrayContaining(["Round 1", "Repechage"]),
    );
    expect(isRepechageEarlyStage({ match_code: "MS_QF_01" })).toBe(false);
  });
});

describe("friendlySlotLabel", () => {
  it("shortens match-code placeholders and leaves everything else", () => {
    expect(friendlySlotLabel("Loser of XD_RD1_09")).toBe("Loser of R1 #9");
    expect(friendlySlotLabel("Winner of MS_REP_10")).toBe("Winner of Rep #10");
    expect(friendlySlotLabel("Winner of XD_PI_07")).toBe("Winner of Play-in #7");
    expect(friendlySlotLabel("Winner of MS_KO32_01")).toBe("Winner of R32 #1");
    expect(friendlySlotLabel("Winner of MS_KO16_08")).toBe("Winner of R16 #8");
    expect(friendlySlotLabel("Winner of MS_QF_02")).toBe("Winner of QF #2");
    expect(friendlySlotLabel("Loser of MS_SF_01")).toBe("Loser of SF #1");
    expect(friendlySlotLabel("Winner of MS_R2_03")).toBe("Winner of R2 #3");
    expect(friendlySlotLabel("Winner of Play-in")).toBe("Winner of Play-in");
    expect(friendlySlotLabel("Abhishek / Rahul")).toBe("Abhishek / Rahul");
  });
});

describe("defaultRepechageStageRules", () => {
  it("sets the sheets' rules per round for a 42-entry draw", () => {
    const rules = defaultRepechageStageRules(generateRepechageBracket(entrants(42), "MS", "t1", true));
    expect(rules.map((r) => `${r.round_name}:${r.points_to_win}/${r.best_of_sets}/${r.golden_point}`)).toEqual([
      "Round 1:30/1/30",
      "Repechage:30/1/30",
      "Round of 32:30/1/30",
      "Round of 16:30/1/30",
      "Quarterfinal:15/3/21",
      "Semifinal:15/3/21",
      "Final:21/3/30",
    ]);
  });

  it("covers the play-in and gives one rule per round", () => {
    const rows = generateRepechageBracket(entrants(19), "XD", "t1", true);
    const rules = defaultRepechageStageRules(rows);
    expect(rules.map((r) => r.round_name)).toEqual(["Round 1", "Repechage", "Play-in", "Quarterfinal", "Semifinal", "Final"]);
    expect(new Set(rows.map((r) => r.round)).size).toBe(rules.length);
  });
});

describe("bye entries", () => {
  const withBuffer = () => [...entrants(41), { playerId: null, partnerId: null, displayName: "Buffer Player", seed: 42 }];

  it("skips the Buffer Player's matches and moves the others straight on", () => {
    const rows = generateRepechageBracket(withBuffer(), "MS", "t1", true);
    const byCode = new Map(rows.map((r) => [r.match_code, r]));
    // Round 1 #1 (seed 1 v Buffer) and Repechage #1 (Buffer v loser of R1 #20) are never played.
    expect(byCode.has("MS_RD1_01")).toBe(false);
    expect(byCode.has("MS_REP_01")).toBe(false);
    expect(rows).toHaveLength(63 - 2);
    expect(rows.some((r) => /buffer|bye/i.test(`${r.team1_label} ${r.team2_label}`))).toBe(false);
    // Seed 1 is placed straight into the Round of 32 against the winner of Rep #10.
    expect(byCode.get("MS_KO32_01")).toMatchObject({ team1_label: "Seed 1", team2_label: "Winner of MS_REP_10" });
    // The loser of R1 #20 takes Rep #1's knockout slot (sheet M43: W10 v W22).
    const ko = rows.find((r) => r.team2_label === "Loser of MS_RD1_20" || r.team1_label === "Loser of MS_RD1_20")!;
    expect(ko.round_name).toBe("Round of 32");
    expect([ko.team1_label, ko.team2_label]).toContain("Winner of MS_RD1_10");
    expect(byCode.get("MS_RD1_20")!.advances_to_match_loser).toBe(ko.match_code);
  });

  it("leaves no dangling links", () => {
    const rows = generateRepechageBracket(withBuffer(), "MS", "t1", true);
    const codes = new Set(rows.map((r) => r.match_code));
    for (const r of rows) {
      if (r.advances_to_match) expect(codes.has(r.advances_to_match)).toBe(true);
      if (r.advances_to_match_loser) expect(codes.has(r.advances_to_match_loser)).toBe(true);
      for (const l of [r.team1_label, r.team2_label]) {
        const m = /^(?:Winner|Loser) of (.+)$/.exec(l);
        if (m) expect(codes.has(m[1])).toBe(true);
      }
    }
  });

  it("only treats unlinked BYE / Buffer names as byes", () => {
    expect(isByeEntry({ displayName: "BYE", playerId: null })).toBe(true);
    expect(isByeEntry({ displayName: " buffer player ", playerId: null })).toBe(true);
    expect(isByeEntry({ displayName: "Buffer Player", playerId: "p1" })).toBe(false);
    expect(isByeEntry({ displayName: "Byeong Kim", playerId: null })).toBe(false);
  });
});
