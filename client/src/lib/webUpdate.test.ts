import { describe, expect, it } from "vitest";
import { isNewerBuild } from "./webUpdate";

describe("isNewerBuild", () => {
  it("is true only when both ids are known and differ", () => {
    expect(isNewerBuild("abc", "def")).toBe(true);
    expect(isNewerBuild("abc", "abc")).toBe(false);
    expect(isNewerBuild("abc", null)).toBe(false);
    expect(isNewerBuild("", "def")).toBe(false);
  });
});
