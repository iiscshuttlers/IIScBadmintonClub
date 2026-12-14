import { describe, expect, it } from "vitest";
import { generateSingleElimBracket, type BracketParticipant } from "./bracketGenerator";
import {
  countClashes, departmentKey, sameDepartment, separatePairs, separateRoundOne, type SeparationEntry,
} from "./departmentSeparation";

const e = (dept: string | string[], movable = true, name = ""): SeparationEntry & { name: string } => ({
  departments: Array.isArray(dept) ? dept : [dept],
  movable,
  name,
});

describe("departmentKey", () => {
  it("normalises names and ignores non-departments", () => {
    expect(departmentKey("  Computer Science and Automation ")).toBe("computer science and automation");
    expect(departmentKey("Department of Electronic Systems Engineering")).toBe(departmentKey("Electronic Systems Engineering"));
    expect(departmentKey("Computational & Data Sciences")).toBe(departmentKey("Computational and Data Sciences"));
    expect(departmentKey("Other")).toBeNull();
    expect(departmentKey("Guest")).toBeNull();
    expect(departmentKey(null)).toBeNull();
  });
});

describe("sameDepartment", () => {
  it("compares singles and pairs", () => {
    expect(sameDepartment(e("CSA"), e("csa"))).toBe(true);
    expect(sameDepartment(e("CSA"), e("EE"))).toBe(false);
    // Doubles: any partner in common counts.
    expect(sameDepartment(e(["CSA", "Physics"]), e(["EE", "physics"]))).toBe(true);
    expect(sameDepartment(e(["CSA", "Physics"]), e(["EE", "ME"]))).toBe(false);
    // Unknown departments never clash.
    expect(sameDepartment(e([]), e([]))).toBe(false);
    expect(sameDepartment(e("Other"), e("Other"))).toBe(false);
  });
});

describe("separatePairs", () => {
  it("swaps unseeded entries to split same-department matches", () => {
    const pairs: Array<[ReturnType<typeof e>, ReturnType<typeof e>]> = [
      [e("CSA", false, "S1"), e("CSA", true, "a")],
      [e("EE", false, "S2"), e("EE", true, "b")],
    ];
    expect(countClashes(pairs)).toBe(2);
    const out = separatePairs(pairs);
    expect(countClashes(out)).toBe(0);
    // Seeds keep their match.
    expect(out[0][0].name).toBe("S1");
    expect(out[1][0].name).toBe("S2");
    // The input is untouched.
    expect(pairs[0][1].name).toBe("a");
  });

  it("never moves seeds, even when that leaves a clash", () => {
    const pairs: Array<[ReturnType<typeof e>, ReturnType<typeof e>]> = [
      [e("CSA", false, "S1"), e("CSA", false, "S2")],
      [e("EE", true, "a"), e("ME", true, "b")],
    ];
    const out = separatePairs(pairs);
    expect(out[0].map((x) => x.name)).toEqual(["S1", "S2"]);
    expect(countClashes(out)).toBe(1);
  });

  it("keeps clashes it can't avoid and doesn't make things worse", () => {
    const pairs: Array<[ReturnType<typeof e>, ReturnType<typeof e>]> = [
      [e("CSA", true, "a"), e("CSA", true, "b")],
      [e("CSA", true, "c"), e("CSA", true, "d")],
      [e("EE", true, "e"), e("ME", true, "f")],
    ];
    // Four from CSA in three matches: one CSA match is unavoidable.
    expect(countClashes(separatePairs(pairs))).toBe(1);
    const stuck: typeof pairs = [
      [e("CSA", true, "a"), e("CSA", true, "b")],
      [e("CSA", true, "c"), e("CSA", true, "d")],
      [e("CSA", true, "e"), e("EE", true, "f")],
    ];
    expect(countClashes(separatePairs(stuck))).toBe(2);
  });

  it("leaves a clash-free draw alone", () => {
    const pairs: Array<[ReturnType<typeof e>, ReturnType<typeof e>]> = [
      [e("CSA", true, "a"), e("EE", true, "b")],
      [e("ME", true, "c"), e("PH", true, "d")],
    ];
    expect(separatePairs(pairs).flat().map((x) => x.name)).toEqual(["a", "b", "c", "d"]);
  });

  it("prefers swapping with a nearby match", () => {
    const pairs: Array<[ReturnType<typeof e>, ReturnType<typeof e>]> = [
      [e("CSA", false, "S1"), e("CSA", true, "a")],
      [e("EE", false, "S2"), e("ME", true, "near")],
      [e("PH", false, "S3"), e("ME", true, "far")],
    ];
    const out = separatePairs(pairs);
    expect(out[0][1].name).toBe("near");
    expect(out[1][1].name).toBe("a");
    expect(out[2][1].name).toBe("far");
  });
});

describe("separateRoundOne on a generated draw", () => {
  const dept: Record<string, string> = {
    p1: "CSA", p2: "EE", p3: "ME", p4: "PH", p5: "CSA", p6: "EE", p7: "ME", p8: "PH",
  };
  // Seeds 1 and 2 are seeded; the rest were entered in an order that pairs departments.
  const parts: BracketParticipant[] = Object.keys(dept).map((id, i) => ({
    playerId: id, partnerId: null, displayName: id.toUpperCase(), seed: i + 1,
  }));
  const seeded = new Set(["p1", "p2"]);
  const describe8 = (s: { playerId: string | null }) =>
    s.playerId ? { departments: [dept[s.playerId]], seeded: seeded.has(s.playerId) } : null;

  it("removes the clashes and keeps every entry exactly once", () => {
    const rows = generateSingleElimBracket(parts, "MS", "t1");
    const r1 = rows.filter((r) => r.round === 1);
    // Standard placement: 1v8, 5v4, 3v6, 7v2 → p3 (ME) v p6 (EE) etc. Force clashes by swapping departments.
    const clashy: Record<string, string> = { ...dept };
    for (const r of r1) if (r.player1_id && r.player2_id) clashy[r.player2_id] = clashy[r.player1_id];
    const res = separateRoundOne(rows, (s) =>
      s.playerId ? { departments: [clashy[s.playerId]], seeded: seeded.has(s.playerId) } : null,
    );
    expect(res.clashesBefore).toBe(4);
    expect(res.clashesAfter).toBe(0);
    const after = res.rows.filter((r) => r.round === 1).flatMap((r) => [r.player1_id, r.player2_id]);
    expect([...after].sort()).toEqual(Object.keys(dept).sort());
    // Seeds didn't move.
    for (const r of r1) {
      for (const id of [r.player1_id, r.player2_id]) {
        if (id && seeded.has(id)) {
          const same = res.rows.find((x) => x.match_code === r.match_code)!;
          expect([same.player1_id, same.player2_id]).toContain(id);
        }
      }
    }
    // Labels travel with their players; later rounds are untouched.
    for (const r of res.rows.filter((x) => x.round === 1)) {
      expect(r.team1_label).toBe(r.player1_id!.toUpperCase());
      expect(r.team2_label).toBe(r.player2_id!.toUpperCase());
    }
    expect(res.rows.filter((r) => r.round > 1)).toEqual(rows.filter((r) => r.round > 1));
  });

  it("returns the same rows when nothing clashes", () => {
    const rows = generateSingleElimBracket(parts, "MS", "t1");
    const res = separateRoundOne(rows, describe8);
    expect(res.clashesBefore).toBe(0);
    expect(res.rows).toBe(rows);
  });

  it("leaves bye matches and doubles partners together", () => {
    const pairs: BracketParticipant[] = [
      { playerId: "a1", partnerId: "a2", displayName: "A1 & A2", seed: 1 },
      { playerId: "b1", partnerId: "b2", displayName: "B1 & B2", seed: 2 },
      { playerId: "c1", partnerId: "c2", displayName: "C1 & C2", seed: 3 },
      { playerId: "d1", partnerId: "d2", displayName: "D1 & D2", seed: 4 },
      { playerId: "e1", partnerId: "e2", displayName: "E1 & E2", seed: 5 },
    ];
    const d: Record<string, string> = { a1: "X", a2: "Y", b1: "Q", b2: "R", c1: "S", c2: "T", d1: "U", d2: "S", e1: "Z", e2: "W" };
    const rows = generateSingleElimBracket(pairs, "MD", "t1");
    const res = separateRoundOne(rows, (s) =>
      s.playerId ? { departments: [d[s.playerId], s.partnerId ? d[s.partnerId] : null], seeded: false } : null,
    );
    for (const r of res.rows) {
      if (r.player1_id) expect(r.player3_id).toBe(r.player1_id.replace("1", "2"));
      if (r.player2_id) expect(r.player4_id).toBe(r.player2_id.replace("1", "2"));
    }
    // Bye matches keep their BYE.
    expect(res.rows.filter((r) => r.team2_label === "BYE").length).toBe(rows.filter((r) => r.team2_label === "BYE").length);
  });
});
