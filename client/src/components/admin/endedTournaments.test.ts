import { describe, expect, it } from "vitest";
import { endedButStillLive } from "./endedTournaments";

describe("endedButStillLive", () => {
  const today = "2026-12-14";

  it("flags a live tournament once its last IST day is over", () => {
    expect(endedButStillLive({ status: "active", end_date: "2026-12-13" }, today)).toBe(true);
    // The last day itself is still a playing day.
    expect(endedButStillLive({ status: "active", end_date: "2026-12-14" }, today)).toBe(false);
    expect(endedButStillLive({ status: "active", end_date: "2026-12-20" }, today)).toBe(false);
  });

  it("reads a timestamp end date in IST, not UTC", () => {
    // 13 Dec 20:00 UTC is 14 Dec 01:30 IST: the tournament ends today, not yesterday.
    expect(endedButStillLive({ status: "active", end_date: "2026-12-13T20:00:00Z" }, today)).toBe(false);
    expect(endedButStillLive({ status: "active", end_date: "2026-12-13T10:00:00Z" }, today)).toBe(true);
  });

  it("ignores tournaments that are not live or have no end date", () => {
    expect(endedButStillLive({ status: "completed", end_date: "2026-11-01" }, today)).toBe(false);
    expect(endedButStillLive({ status: "draft", end_date: "2026-11-01" }, today)).toBe(false);
    expect(endedButStillLive({ status: "active", end_date: null }, today)).toBe(false);
  });
});
