import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  result: { data: [] as unknown, error: null as null | { message: string; code?: string } },
}));

vi.mock("@/lib/supabase", () => {
  // .order() can be awaited or chained again, like the real query builder.
  function settle(): Promise<unknown> {
    return Object.assign(Promise.resolve(db.result), { order: settle });
  }
  const query = { select: () => query, eq: () => query, order: settle };
  return { supabase: { rpc: db.rpc, from: () => query } };
});

import { fairShuffle } from "@/lib/fairDraw";
import { drawRefusalText, fetchDrawRecords, runRandomDraw } from "./drawRecords";

const entries = ["c", "d", "e", "f"].map((id) => ({ id, name: id.toUpperCase() }));

beforeEach(() => {
  db.rpc.mockReset();
  db.result = { data: [], error: null };
});

describe("runRandomDraw", () => {
  it("shuffles the server's list with the server's number and saves that order", async () => {
    db.rpc
      .mockResolvedValueOnce({ data: { status: "started", id: "d1", attempt: 2, algorithm: "fairdraw-v1", draw_number: 42, entries, positions: [3, 4, 5, 6], fixed_seeds: 2 }, error: null })
      .mockResolvedValueOnce({ data: { status: "saved", attempt: 2, has_draw: true }, error: null });
    const res = await runRandomDraw("t1", "MS", ["c", "d", "e", "f"]);
    expect(db.rpc).toHaveBeenNthCalledWith(1, "start_random_draw", { p_tournament_id: "t1", p_category: "MS", p_entry_ids: ["c", "d", "e", "f"] });
    expect(db.rpc).toHaveBeenNthCalledWith(2, "save_random_draw", { p_draw_id: "d1", p_order: fairShuffle(["c", "d", "e", "f"], 42) });
    expect(res).toEqual({ status: "saved", attempt: 2, drawNumber: 42, hasDraw: true });
  });

  it("stops at a refused start", async () => {
    db.rpc.mockResolvedValueOnce({ data: { status: "refused", reason: "draw_started" }, error: null });
    expect(await runRandomDraw("t1", "MS", ["c", "d"])).toEqual({ status: "refused", reason: "draw_started" });
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });

  it("reports a missing migration as not available", async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: "no function", code: "PGRST202" } });
    expect(await runRandomDraw("t1", "MS", ["c", "d"])).toEqual({ status: "refused", reason: "not_available" });
  });

  it("turns the permission error into plain words", async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: "draw_forbidden: only the tournament's organisers can draw", code: "42501" } });
    await expect(runRandomDraw("t1", "MS", ["c", "d"])).rejects.toThrow(/^Only the tournament's organisers can do that/);
  });
});

describe("fetchDrawRecords", () => {
  it("is unavailable until the table exists", async () => {
    db.result = { data: null, error: { message: "relation does not exist", code: "42P01" } };
    expect(await fetchDrawRecords("t1")).toEqual({ available: false, records: [] });
  });

  it("returns the rows", async () => {
    db.result = { data: [{ id: "r1" }], error: null };
    expect(await fetchDrawRecords("t1")).toEqual({ available: true, records: [{ id: "r1" }] });
  });
});

it("has a text for every refusal it can get", () => {
  for (const r of ["draw_started", "entries_changed", "seeds_missing", "seeds_repeated", "not_the_draw", "superseded", "not_available"]) {
    expect(drawRefusalText(r)).not.toBe("The draw couldn't be made.");
  }
  expect(drawRefusalText("mystery")).toBe("The draw couldn't be made.");
});
