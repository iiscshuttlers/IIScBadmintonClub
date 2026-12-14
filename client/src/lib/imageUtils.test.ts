import { describe, expect, it } from "vitest";
import { isHeic } from "./imageUtils";

describe("isHeic", () => {
  it("recognises iPhone photos by name or type", () => {
    expect(isHeic({ name: "IMG_0001.HEIC", type: "" })).toBe(true);
    expect(isHeic({ name: "photo.heif", type: "" })).toBe(true);
    expect(isHeic({ name: "x", type: "image/heic" })).toBe(true);
    expect(isHeic({ name: "photo.jpg", type: "image/jpeg" })).toBe(false);
  });
});
