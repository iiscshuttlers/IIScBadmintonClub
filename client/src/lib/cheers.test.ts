import { describe, expect, it } from "vitest";
import {
  NO_CHEERS,
  addCheer,
  cheerTotal,
  cheersLabel,
  countsFromRow,
  maxCounts,
  parseCheerAnswer,
  refusalMessage,
  shortCount,
} from "@/lib/cheers";

describe("countsFromRow", () => {
  it("reads an aggregate row", () => {
    expect(countsFromRow({ side1_clap: 3, side1_fire: 1, side2_clap: 0, side2_fire: "2" })).toEqual({
      side1: { clap: 3, fire: 1 },
      side2: { clap: 0, fire: 2 },
    });
  });

  it("treats a missing row or junk as zero", () => {
    expect(countsFromRow(null)).toEqual(NO_CHEERS);
    expect(countsFromRow({ side1_clap: -4, side1_fire: "x", side2_clap: null })).toEqual(NO_CHEERS);
  });
});

describe("addCheer", () => {
  it("adds one to the right side and kind without touching the input", () => {
    const next = addCheer(NO_CHEERS, 2, "fire");
    expect(next).toEqual({ side1: { clap: 0, fire: 0 }, side2: { clap: 0, fire: 1 } });
    expect(NO_CHEERS.side2.fire).toBe(0);
    expect(cheerTotal(addCheer(next, 1, "clap"))).toBe(2);
  });
});

describe("maxCounts", () => {
  it("keeps the newer (higher) count per side and kind", () => {
    const rpc = { side1: { clap: 5, fire: 1 }, side2: { clap: 0, fire: 2 } };
    const realtime = { side1: { clap: 6, fire: 1 }, side2: { clap: 0, fire: 1 } };
    expect(maxCounts(rpc, realtime)).toEqual({ side1: { clap: 6, fire: 1 }, side2: { clap: 0, fire: 2 } });
  });
});

describe("parseCheerAnswer", () => {
  it("reads an accepted cheer", () => {
    const a = parseCheerAnswer({
      accepted: true,
      remaining: 29,
      counts: { side1_clap: 1, side1_fire: 0, side2_clap: 0, side2_fire: 0 },
    });
    expect(a).toEqual({
      accepted: true,
      reason: null,
      remaining: 29,
      retryInMs: 0,
      counts: { side1: { clap: 1, fire: 0 }, side2: { clap: 0, fire: 0 } },
    });
  });

  it("reads refusals and ignores unknown reasons", () => {
    expect(parseCheerAnswer({ accepted: false, reason: "too_fast", retry_in: 1200 })).toMatchObject({
      accepted: false,
      reason: "too_fast",
      retryInMs: 1200,
    });
    expect(parseCheerAnswer({ accepted: false, reason: "cap" }).reason).toBe("cap");
    expect(parseCheerAnswer({ accepted: false, reason: "weird" }).reason).toBeNull();
    expect(parseCheerAnswer(null)).toMatchObject({ accepted: false, reason: null, counts: NO_CHEERS });
  });
});

describe("messages and display", () => {
  it("only speaks up when it helps", () => {
    expect(refusalMessage("too_fast")).toBeNull();
    expect(refusalMessage(null)).toBeNull();
    expect(refusalMessage("cap")).toMatch(/all your cheers/);
    expect(refusalMessage("not_live")).toMatch(/live/);
    expect(refusalMessage("off")).toMatch(/turned cheers off/);
  });

  it("shortens big counts", () => {
    expect(shortCount(0)).toBe("0");
    expect(shortCount(999)).toBe("999");
    expect(shortCount(1000)).toBe("1k");
    expect(shortCount(1250)).toBe("1.2k");
    expect(shortCount(12_900)).toBe("12k");
  });

  it("labels counts for screen readers", () => {
    expect(cheersLabel({ clap: 1, fire: 0 })).toBe("1 clap and 0 fires");
    expect(cheersLabel({ clap: 2, fire: 1 })).toBe("2 claps and 1 fire");
  });
});
