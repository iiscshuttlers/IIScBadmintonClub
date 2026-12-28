import { describe, expect, it, vi } from "vitest";

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock("@capacitor/filesystem", () => ({ Filesystem: {}, Directory: {} }));
vi.mock("@capacitor/share", () => ({ Share: {} }));
vi.mock("@capacitor-community/file-opener", () => ({ FileOpener: {} }));
vi.mock("./conveners", () => ({ loadConveners: vi.fn() }));

import { sponsorBoxes } from "@/lib/certificate";

describe("certificate sponsor row", () => {
  it("prints nothing without sponsors", () => {
    expect(sponsorBoxes(0)).toEqual([]);
  });

  it("centres up to four boxes between the signatures", () => {
    const one = sponsorBoxes(1);
    expect(one).toEqual([{ x: 652, w: 96 }]);
    const four = sponsorBoxes(6);
    expect(four).toHaveLength(4);
    const left = four[0].x;
    const right = four[3].x + four[3].w;
    expect((left + right) / 2).toBe(700);
    // Clear of the signature blocks (left ends at 418, right starts at 862).
    expect(left).toBeGreaterThan(420);
    expect(right).toBeLessThan(862);
    expect(four.every((b) => b.w > 60)).toBe(true);
    // Three fit at full size.
    expect(sponsorBoxes(3).every((b) => b.w === 96)).toBe(true);
  });
});
