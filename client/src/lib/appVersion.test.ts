import { describe, expect, it } from "vitest";
import { minimumVersionCode, newerVersion } from "./appVersion";

describe("newerVersion", () => {
  it("prefers the website's newer release over a stale admin record", () => {
    const db = { versionCode: "418", versionName: "4.18", forcedAt: 1 };
    const web = { versionCode: 438, versionName: "4.38" };
    expect(newerVersion(db, web)?.versionName).toBe("4.38");
  });

  it("keeps an admin's forced prompt for the same version", () => {
    expect(newerVersion({ versionCode: 438, forcedAt: 99 }, { versionCode: 438, versionName: "4.38" })).toMatchObject({ versionName: "4.38", forcedAt: 99 });
  });

  it("ignores missing or broken sources", () => {
    expect(newerVersion(null, { versionCode: "x" }, undefined)).toBeNull();
    expect(newerVersion(null, { versionCode: 438 })?.versionCode).toBe(438);
  });
});

describe("minimumVersionCode", () => {
  it("takes the highest minimum from any source", () => {
    expect(minimumVersionCode({ minVersionCode: 438 }, { minVersionCode: "440" })).toBe(440);
  });
  it("is 0 when no source sets one", () => {
    expect(minimumVersionCode(null, { versionCode: 439 }, undefined)).toBe(0);
  });
});
