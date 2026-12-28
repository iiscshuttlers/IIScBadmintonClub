import { describe, expect, it } from "vitest";
import {
  DEFAULT_BELOW_BUILD,
  REPORT_EVERY_MS,
  cleanVersionName,
  isInstallId,
  isReportable,
  newInstallId,
  parseBuild,
  parseInstallSummary,
  parseLastReport,
  reportKey,
  shouldReport,
  versionLabel,
  type InstallReport,
} from "./appInstalls";

const android: InstallReport = { platform: "android", versionName: "4.41", build: 441, signedIn: true, playerId: "p1" };

describe("install ids", () => {
  it("makes v4 UUIDs", () => {
    expect(isInstallId(newInstallId())).toBe(true);
    let i = 0;
    const seq = () => ((i++ * 7) % 16) / 16;
    const id = newInstallId(seq);
    expect(isInstallId(id)).toBe(true);
    expect(id[14]).toBe("4");
    expect(isInstallId("not-an-id")).toBe(false);
    expect(isInstallId(null)).toBe(false);
  });
});

describe("version values", () => {
  it("keeps whole positive builds only", () => {
    expect(parseBuild("440")).toBe(440);
    expect(parseBuild(441)).toBe(441);
    expect(parseBuild("")).toBeNull();
    expect(parseBuild("4.4")).toBeNull();
    expect(parseBuild(0)).toBeNull();
    expect(parseBuild(undefined)).toBeNull();
  });

  it("keeps plain version names only", () => {
    expect(cleanVersionName(" 4.40 ")).toBe("4.40");
    expect(cleanVersionName("4.40-beta_1")).toBe("4.40-beta_1");
    expect(cleanVersionName("4.40 <script>")).toBeNull();
    expect(cleanVersionName("x".repeat(21))).toBeNull();
    expect(cleanVersionName(4.4)).toBeNull();
  });
});

describe("when to report", () => {
  const now = Date.UTC(2026, 11, 22, 6, 0);
  const key = reportKey(android);

  it("sends the first time, then at most once a day", () => {
    expect(shouldReport(null, key, now)).toBe(true);
    expect(shouldReport({ at: now - 60_000, key }, key, now)).toBe(false);
    expect(shouldReport({ at: now - REPORT_EVERY_MS + 1, key }, key, now)).toBe(false);
    expect(shouldReport({ at: now - REPORT_EVERY_MS, key }, key, now)).toBe(true);
  });

  it("sends again straight away after an update, a sign-in or a sign-out", () => {
    const last = { at: now - 60_000, key };
    expect(shouldReport(last, reportKey({ ...android, build: 442, versionName: "4.42" }), now)).toBe(true);
    expect(shouldReport(last, reportKey({ ...android, playerId: "p2" }), now)).toBe(true);
    expect(shouldReport(last, reportKey({ ...android, signedIn: false, playerId: null }), now)).toBe(true);
  });

  it("treats a clock moved backwards as due", () => {
    expect(shouldReport({ at: now + 60_000, key }, key, now)).toBe(true);
  });

  it("tells signed in without a profile apart from signed out", () => {
    expect(reportKey({ ...android, signedIn: true, playerId: null })).not.toBe(reportKey({ ...android, signedIn: false, playerId: null }));
  });

  it("reads the stored marker defensively", () => {
    expect(parseLastReport(JSON.stringify({ at: 5, key: "k" }))).toEqual({ at: 5, key: "k" });
    expect(parseLastReport("{bad json")).toBeNull();
    expect(parseLastReport(JSON.stringify({ at: "5", key: "k" }))).toBeNull();
    expect(parseLastReport(null)).toBeNull();
  });

  it("reports only from signed-in sessions", () => {
    expect(isReportable({ platform: "web", signedIn: false })).toBe(false);
    expect(isReportable({ platform: "web", signedIn: true })).toBe(true);
    expect(isReportable({ platform: "android", signedIn: false })).toBe(false);
    expect(isReportable({ platform: "android", signedIn: true })).toBe(true);
  });
});

describe("admin summary", () => {
  it("parses app_install_summary", () => {
    const s = parseInstallSummary({
      days: 30,
      below_build: 440,
      versions: [
        { platform: "android", version_name: "4.41", build: 441, installs: 12, signed_out: 2, members: 9, last_seen: "2026-12-21T10:00:00Z" },
        { platform: "web", version_name: "4.41", build: 441, installs: 4, signed_out: 0, members: 4, last_seen: null },
      ],
      totals: { installs: 16, android: 12, web: 4, signed_out_android: 2, members: 12 },
      push_tokens: { total: 5, android: 5, refreshed: 3, members: 4 },
      below_members: [{ player_id: "p9", name: "Ravi", platform: "android", version_name: "4.39", build: 439, last_seen: "2026-12-20T10:00:00Z" }, { name: "no id" }],
      below_signed_out: 1,
    });
    expect(s.versions).toHaveLength(2);
    expect(s.versions[0]).toMatchObject({ platform: "android", build: 441, installs: 12, signedOut: 2, members: 9 });
    expect(s.totals).toEqual({ installs: 16, android: 12, web: 4, signedOutAndroid: 2, members: 12 });
    expect(s.pushTokens).toEqual({ total: 5, android: 5, refreshed: 3, members: 4 });
    expect(s.belowMembers).toEqual([
      { playerId: "p9", name: "Ravi", platform: "android", versionName: "4.39", build: 439, lastSeen: "2026-12-20T10:00:00Z" },
    ]);
    expect(s.belowSignedOut).toBe(1);
    expect(s.belowBuild).toBe(440);
  });

  it("falls back to empty values", () => {
    const s = parseInstallSummary(null, 441);
    expect(s.belowBuild).toBe(441);
    expect(s.days).toBe(30);
    expect(s.versions).toEqual([]);
    expect(s.totals.installs).toBe(0);
    expect(DEFAULT_BELOW_BUILD).toBe(440);
  });

  it("labels versions", () => {
    expect(versionLabel("4.40", 440)).toBe("4.40 (440)");
    expect(versionLabel("4.40", null)).toBe("4.40");
    expect(versionLabel(null, 440)).toBe("build 440");
    expect(versionLabel(null, null)).toBe("unknown");
  });
});
