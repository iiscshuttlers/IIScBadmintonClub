import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const rpc = vi.fn();
const native = { on: false };

vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: vi.fn(async ({ key }: { key: string }) => ({ value: store.get(key) ?? null })),
    set: vi.fn(async ({ key, value }: { key: string; value: string }) => void store.set(key, value)),
  },
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => native.on, getPlatform: () => (native.on ? "android" : "web") },
}));
vi.mock("@capacitor/app", () => ({ App: { getInfo: vi.fn(async () => ({ version: "4.41", build: "441" })) } }));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import { fetchAppInstallSummary, reportInstallIfDue } from "./appInstalls";
import { INSTALL_ID_KEY, LAST_REPORT_KEY } from "@/lib/appInstalls";

const DAY = 24 * 60 * 60_000;
const T0 = Date.UTC(2026, 11, 22, 6, 0);

beforeEach(() => {
  store.clear();
  rpc.mockReset();
  rpc.mockResolvedValue({ data: null, error: null });
  native.on = true;
});

describe("reportInstallIfDue", () => {
  it("sends an Android install once a day with its version and a kept install id", async () => {
    await reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0);
    expect(rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = rpc.mock.calls[0];
    expect(fn).toBe("record_app_install");
    expect(args).toMatchObject({ p_platform: "android", p_version_name: "4.41", p_build: 441, p_player_id: "p1" });
    expect(args.p_install_id).toBe(store.get(INSTALL_ID_KEY));

    await reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0 + 60_000);
    expect(rpc).toHaveBeenCalledTimes(1);

    await reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0 + DAY);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1][1].p_install_id).toBe(args.p_install_id);
  });

  it("sends nothing after sign-out (only signed-in sessions report)", async () => {
    await reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0);
    await reportInstallIfDue({ signedIn: false, playerId: "p1" }, T0 + 1000);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("ignores a signed-out Android start", async () => {
    await reportInstallIfDue({ signedIn: false, playerId: null }, T0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a burst of calls sends once", async () => {
    await Promise.all([1, 2, 3].map(() => reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0)));
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("ignores signed-out website visits", async () => {
    native.on = false;
    await reportInstallIfDue({ signedIn: false, playerId: null }, T0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("retries next start after a network error, but not after 'not applied yet'", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "fetch failed" } });
    await reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0);
    expect(store.has(LAST_REPORT_KEY)).toBe(false);

    rpc.mockResolvedValueOnce({ data: null, error: { message: "no function", code: "PGRST202" } });
    await reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0 + 1000);
    expect(store.has(LAST_REPORT_KEY)).toBe(true);
    await reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0 + 2000);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("never throws", async () => {
    rpc.mockRejectedValueOnce(new Error("boom"));
    await expect(reportInstallIfDue({ signedIn: true, playerId: "p1" }, T0)).resolves.toBeUndefined();
  });
});

describe("fetchAppInstallSummary", () => {
  it("reports the feature off until the migration is applied", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "missing", code: "PGRST202" } });
    expect(await fetchAppInstallSummary(440)).toEqual({ available: false, summary: null });
  });

  it("passes the build and window", async () => {
    rpc.mockResolvedValueOnce({ data: { below_build: 441, days: 30 }, error: null });
    const res = await fetchAppInstallSummary(441, 30);
    expect(rpc).toHaveBeenCalledWith("app_install_summary", { p_below_build: 441, p_days: 30 });
    expect(res.available).toBe(true);
    expect(res.summary?.belowBuild).toBe(441);
  });
});
