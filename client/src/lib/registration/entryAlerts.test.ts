import { describe, expect, it } from "vitest";
import { parseEntryAlertPayload, summariseEntryWindows, waitingText } from "./entryAlerts";
import { registrationWindow, type RegistrationWindowInput } from "./window";

const NOW = "2026-12-21T06:30:00.000Z"; // 12:00 IST
const base: RegistrationWindowInput = { flagOn: true, formatFamily: "OPEN_EVENT", status: "upcoming", now: NOW };
const w = (over: Partial<RegistrationWindowInput>) => registrationWindow({ ...base, ...over });

describe("summariseEntryWindows", () => {
  it("not open yet: earliest opening across categories", () => {
    const s = summariseEntryWindows([
      w({ categoryOpensAt: "2026-12-25T12:30:00.000Z" }),
      w({ categoryOpensAt: "2026-12-23T12:30:00.000Z" }),
    ]);
    expect(s).toEqual({ state: "not_open", opensAt: "2026-12-23T12:30:00.000Z", closesAt: null, closingSoon: false });
  });

  it("open as soon as one category opens (an alert then goes out)", () => {
    const s = summariseEntryWindows([
      w({ categoryOpensAt: "2026-12-25T12:30:00.000Z" }),
      w({ tournamentOpensAt: "2026-12-20T12:30:00.000Z", tournamentClosesAt: "2026-12-28T12:30:00.000Z" }),
    ]);
    expect(s.state).toBe("open");
    expect(s.closesAt).toBe("2026-12-28T12:30:00.000Z");
    expect(s.closingSoon).toBe(false);
  });

  it("closing soon within 24 hours of the earliest open deadline", () => {
    const s = summariseEntryWindows([
      w({ tournamentClosesAt: "2026-12-22T00:30:00.000Z" }),
      w({ categoryClosesAt: "2026-12-30T00:30:00.000Z" }),
    ]);
    expect(s).toMatchObject({ state: "open", closesAt: "2026-12-22T00:30:00.000Z", closingSoon: true });
  });

  it("closed when every category is locked; hidden when the flag is off or there are none", () => {
    expect(summariseEntryWindows([w({ lockedAt: NOW }), w({ hasDraw: true })]).state).toBe("closed");
    expect(summariseEntryWindows([w({ flagOn: false, categoryOpensAt: "2026-12-25T12:30:00.000Z" })]).state).toBe("hidden");
    expect(summariseEntryWindows([w({ formatFamily: "TEAM", categoryOpensAt: "2026-12-25T12:30:00.000Z" })]).state).toBe("hidden");
    expect(summariseEntryWindows([]).state).toBe("hidden");
    expect(summariseEntryWindows([undefined, null]).state).toBe("hidden");
  });

  it("a locked category doesn't stop another from counting as not open", () => {
    expect(summariseEntryWindows([w({ lockedAt: NOW }), w({ categoryOpensAt: "2026-12-25T12:30:00.000Z" })]).state).toBe("not_open");
  });
});

describe("parseEntryAlertPayload", () => {
  it("reads the state and counts (bigint counts may arrive as strings)", () => {
    expect(parseEntryAlertPayload({ subscribed: true, can_manage: true, waiting: "4", alerted: 0 })).toEqual({
      available: true,
      subscribed: true,
      canManage: true,
      waiting: 4,
      alerted: 0,
    });
    expect(parseEntryAlertPayload({ subscribed: false, waiting: null })).toMatchObject({ subscribed: false, canManage: false, waiting: null });
    expect(parseEntryAlertPayload(null)).toMatchObject({ available: true, subscribed: false });
  });
});

describe("waitingText", () => {
  it("tells organisers how many are waiting", () => {
    expect(waitingText({ waiting: 0, alerted: 0 })).toBeNull();
    expect(waitingText({ waiting: null, alerted: null })).toBeNull();
    expect(waitingText({ waiting: 1, alerted: 0 })).toBe("1 person waiting for an alert when entries open");
    expect(waitingText({ waiting: 0, alerted: 7 })).toBe("7 people told when entries opened");
    expect(waitingText({ waiting: 2, alerted: 3 })).toBe("2 people waiting for an alert when entries open · 3 people already told");
  });
});
