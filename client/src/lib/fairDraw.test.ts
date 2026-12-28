import { describe, expect, it } from "vitest";
import {
  checkDrawRecord,
  drawCountText,
  drawRandom,
  fairShuffle,
  FAIR_DRAW_ALGORITHM,
  groupDrawRecords,
  parseDrawNumber,
  planRandomDraw,
  randomIndex,
  seedsFollowDraw,
  seedsForOrder,
  type DrawRecord,
} from "./fairDraw";

const TEN = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];

describe("fairShuffle", () => {
  // Pinned outputs: if these change, every logged draw would stop checking out.
  it.each([
    [0, "dfjbeiacgh"],
    [1, "ibfdgcjhae"],
    [42, "jgdfaebihc"],
    [123456789, "aicdhgfjbe"],
    [2 ** 48 - 1, "ghdjifacbe"],
  ])("draw number %s gives a fixed order", (n, expected) => {
    expect(fairShuffle(TEN, n).join("")).toBe(expected);
  });

  it("pins the generator's first outputs", () => {
    const next = drawRandom(42);
    expect([next(), next(), next()]).toEqual([2402983902, 4041935872, 3811993807]);
  });

  it("same list and same number give the same order", () => {
    for (const n of [7, 99_999, 2 ** 40 + 3]) expect(fairShuffle(TEN, n)).toEqual(fairShuffle(TEN, n));
  });

  it("returns a permutation and leaves the input alone", () => {
    const input = TEN.slice();
    const out = fairShuffle(input, 5);
    expect(input).toEqual(TEN);
    expect(out.slice().sort()).toEqual(TEN);
  });

  it("handles tiny lists", () => {
    expect(fairShuffle([], 3)).toEqual([]);
    expect(fairShuffle(["x"], 3)).toEqual(["x"]);
  });

  it("different numbers usually give different orders", () => {
    const orders = new Set(Array.from({ length: 50 }, (_, n) => fairShuffle(TEN, n * 7919).join("")));
    expect(orders.size).toBeGreaterThan(45);
  });

  it("spreads entries evenly over positions", () => {
    const counts = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    const runs = 4000;
    for (let n = 0; n < runs; n++) {
      fairShuffle([0, 1, 2, 3], n * 2654435761).forEach((item, pos) => counts[item][pos]++);
    }
    for (const row of counts) for (const c of row) expect(Math.abs(c - runs / 4)).toBeLessThan(runs * 0.05);
  });

  it("rejects numbers that aren't draw numbers", () => {
    expect(() => fairShuffle(TEN, -1)).toThrow();
    expect(() => fairShuffle(TEN, 1.5)).toThrow();
    expect(() => fairShuffle(TEN, 2 ** 48)).toThrow();
  });
});

describe("parseDrawNumber / randomIndex", () => {
  it("accepts whole numbers and numeric strings in range", () => {
    expect(parseDrawNumber(12)).toBe(12);
    expect(parseDrawNumber("281474976710655")).toBe(2 ** 48 - 1);
    expect(parseDrawNumber("12a")).toBeNull();
    expect(parseDrawNumber(null)).toBeNull();
    expect(parseDrawNumber(2 ** 48)).toBeNull();
  });

  it("stays in range", () => {
    const next = drawRandom(1);
    for (let i = 0; i < 200; i++) {
      const k = (i % 9) + 1;
      const x = randomIndex(next, k);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(k);
    }
  });
});

const entry = (id: string, seed: number | null, name = id.toUpperCase(), playerId: string | null = `p-${id}`) => ({
  id,
  seed,
  displayName: name,
  playerId,
});

describe("planRandomDraw", () => {
  it("keeps the published seeds and draws the rest in seed order", () => {
    // 6 entries -> 2 published seeds.
    const plan = planRandomDraw([entry("f", 6), entry("a", 1), entry("c", 3), entry("b", 2), entry("e", 5), entry("d", 4)]);
    expect(plan.fixedSeeds).toBe(2);
    expect(plan.movable.map((m) => m.id)).toEqual(["c", "d", "e", "f"]);
    expect(plan.positions).toEqual([3, 4, 5, 6]);
    expect(plan.problem).toBeNull();
  });

  it("leaves byes and buffer players where they are", () => {
    const plan = planRandomDraw([
      entry("a", 1), entry("b", 2), entry("c", 3), entry("bye", 4, "BYE", null), entry("d", 5), entry("buf", 6, "Buffer Player", null),
    ]);
    expect(plan.movable.map((m) => m.id)).toEqual(["c", "d"]);
    expect(plan.positions).toEqual([3, 5]);
  });

  it("reports missing and repeated seeds", () => {
    expect(planRandomDraw([entry("a", 1), entry("b", 2), entry("c", null), entry("d", 4)]).problem).toBe("seeds_missing");
    expect(planRandomDraw([entry("a", 1), entry("b", 2), entry("c", 3), entry("d", 3)]).problem).toBe("seeds_repeated");
    expect(planRandomDraw([entry("a", 1), entry("b", 2), entry("c", 3), entry("d", 4)]).problem).toBeNull();
    expect(planRandomDraw([entry("a", 1)]).problem).toBe("too_few");
  });

  it("small categories have no published seeds", () => {
    const plan = planRandomDraw([entry("a", 1), entry("b", 2), entry("c", 3)]);
    expect(plan.fixedSeeds).toBe(0);
    expect(plan.movable).toHaveLength(3);
  });
});

describe("seedsForOrder", () => {
  it("gives the i-th drawn entry the i-th position", () => {
    expect(seedsForOrder(["d", "c"], [3, 4])).toEqual({ d: 3, c: 4 });
    expect(() => seedsForOrder(["d"], [3, 4])).toThrow();
  });
});

const record = (over: Partial<DrawRecord> = {}): DrawRecord => {
  const entries = ["c", "d", "e", "f"].map((id) => ({ id, name: id.toUpperCase() }));
  return {
    id: "r1",
    tournament_id: "t1",
    category: "MS",
    attempt: 1,
    algorithm: FAIR_DRAW_ALGORITHM,
    draw_number: 42,
    entries,
    positions: [3, 4, 5, 6],
    fixed_seeds: 2,
    result: fairShuffle(entries.map((e) => e.id), 42),
    created_by_name: "Organiser",
    created_at: "2026-12-22T10:00:00Z",
    saved_at: "2026-12-22T10:00:01Z",
    ...over,
  };
};

describe("checkDrawRecord", () => {
  it("matches when the saved order is the re-run", () => {
    expect(checkDrawRecord(record()).kind).toBe("match");
  });

  it("accepts the draw number as a string (bigint from the API)", () => {
    expect(checkDrawRecord(record({ draw_number: "42" })).kind).toBe("match");
  });

  it("finds a saved order that doesn't follow the number", () => {
    const r = record();
    const tampered = r.result!.slice().reverse();
    const check = checkDrawRecord({ ...r, result: tampered });
    expect(check.kind).toBe("mismatch");
    if (check.kind === "mismatch") expect(check.firstDifference).toBe(0);
  });

  it("says when an attempt was never saved", () => {
    expect(checkDrawRecord(record({ result: null })).kind).toBe("not_saved");
  });

  it("refuses unknown methods and bad numbers", () => {
    expect(checkDrawRecord(record({ algorithm: "other" })).kind).toBe("cannot_check");
    expect(checkDrawRecord(record({ draw_number: "x" })).kind).toBe("cannot_check");
  });
});

describe("seedsFollowDraw", () => {
  it("follows while every drawn entry keeps its position", () => {
    const r = record();
    const current = r.result!.map((id, i) => ({ id, seed: r.positions[i] }));
    expect(seedsFollowDraw(r, [...current, { id: "a", seed: 1 }])).toBe("follows");
  });

  it("changes when a seed is edited or an entry is gone", () => {
    const r = record();
    const current = r.result!.map((id, i) => ({ id, seed: r.positions[i] }));
    expect(seedsFollowDraw(r, current.map((c, i) => (i === 0 ? { ...c, seed: 9 } : c)))).toBe("changed");
    expect(seedsFollowDraw(r, current.slice(1))).toBe("changed");
    expect(seedsFollowDraw(record({ result: null }), current)).toBe("not_saved");
  });
});

describe("texts and grouping", () => {
  it("counts attempts", () => {
    expect(drawCountText(1)).toBe("drawn once");
    expect(drawCountText(2)).toBe("drawn 2 times");
  });

  it("groups by category with attempts in order", () => {
    const g = groupDrawRecords([record({ category: "XD", attempt: 2 }), record({ category: "MS" }), record({ category: "XD", attempt: 1 })]);
    expect(g.map((x) => x.category)).toEqual(["MS", "XD"]);
    expect(g[1].records.map((r) => r.attempt)).toEqual([1, 2]);
  });
});
