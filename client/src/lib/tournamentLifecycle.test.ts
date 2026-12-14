import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeTournamentStatus, isTournamentLive } from "./tournaments";

// 10 Dec 2026, 12:00 IST
const NOW = new Date("2026-12-10T06:30:00Z");

describe("computeTournamentStatus (shared live rule)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  const dates = { start_date: "2026-12-05", end_date: "2026-12-06" };

  it("a tournament left 'active' after its last day is finished, not live", () => {
    expect(computeTournamentStatus({ status: "active", ...dates })).toBe("completed");
    expect(isTournamentLive({ status: "active", ...dates })).toBe(false);
  });

  it("an organiser's early Finish is respected inside the dates", () => {
    expect(computeTournamentStatus({ status: "completed", start_date: "2026-12-09", end_date: "2026-12-11" })).toBe("completed");
  });

  it("going live the evening before counts as live", () => {
    expect(computeTournamentStatus({ status: "active", start_date: "2026-12-11", end_date: "2026-12-12" })).toBe("active");
  });

  it("upcoming follows the dates", () => {
    expect(computeTournamentStatus({ status: "upcoming", start_date: "2026-12-11" })).toBe("upcoming");
    expect(computeTournamentStatus({ status: "upcoming", start_date: "2026-12-09", end_date: "2026-12-11" })).toBe("active");
    expect(computeTournamentStatus({ status: "upcoming", ...dates })).toBe("completed");
  });

  it("keeps drafts, trash and archive as they are", () => {
    for (const status of ["draft", "deleted", "archived"]) {
      expect(computeTournamentStatus({ status, ...dates })).toBe(status);
    }
  });
});
