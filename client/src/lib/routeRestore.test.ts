import { describe, expect, it } from "vitest";
import { RESTORE_WITHIN_MS, parseSavedRoute, routeToRestore, serialiseRoute } from "./routeRestore";

const NOW = 1_800_000_000_000;

describe("routeToRestore", () => {
  const saved = parseSavedRoute(serialiseRoute("/tournaments/abc/draw", NOW - 60_000));

  it("reopens a recent screen in the app", () => {
    expect(routeToRestore(saved, { launchedAsApp: true, now: NOW })).toBe("/tournaments/abc/draw");
  });

  it("never redirects a browser tab that opened Home", () => {
    expect(routeToRestore(saved, { launchedAsApp: false, now: NOW })).toBeNull();
  });

  it("ignores screens left too long ago", () => {
    const old = parseSavedRoute(serialiseRoute("/players", NOW - RESTORE_WITHIN_MS - 1));
    expect(routeToRestore(old, { launchedAsApp: true, now: NOW })).toBeNull();
  });

  it("treats the legacy plain-string value as too old", () => {
    expect(parseSavedRoute("/players")).toEqual({ route: "/players", at: 0 });
    expect(routeToRestore(parseSavedRoute("/players"), { launchedAsApp: true, now: NOW })).toBeNull();
  });

  it("skips entry points and junk", () => {
    expect(routeToRestore(parseSavedRoute(serialiseRoute("/join?x=1", NOW)), { launchedAsApp: true, now: NOW })).toBeNull();
    expect(parseSavedRoute("not a route")).toBeNull();
    expect(parseSavedRoute(null)).toBeNull();
  });
});
