import { describe, expect, it } from "vitest";
import { claimReload, isChunkLoadError } from "./chunkRecovery";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe("isChunkLoadError", () => {
  it.each([
    "Failed to fetch dynamically imported module: https://x/assets/Hub-1.js",
    "Importing a module script failed.",
    "error loading dynamically imported module: https://x/assets/Hub-1.js",
    "Unable to preload CSS for /assets/PlayerProfile-1.css",
  ])("recognises %s", (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true);
  });

  it("recognises a ChunkLoadError by name", () => {
    const e = new Error("whatever");
    e.name = "ChunkLoadError";
    expect(isChunkLoadError(e)).toBe(true);
  });

  it("ignores ordinary errors and non-errors", () => {
    expect(isChunkLoadError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError("Failed to fetch dynamically imported module")).toBe(false);
  });
});

describe("claimReload", () => {
  it("allows one reload, then none inside the window, then again after it", () => {
    const store = memoryStore();
    expect(claimReload(1_000_000, store)).toBe(true);
    expect(claimReload(1_010_000, store)).toBe(false);
    expect(claimReload(1_031_000, store)).toBe(true);
  });

  it("allows the reload when storage is unavailable", () => {
    expect(claimReload(1, null)).toBe(true);
  });
});
