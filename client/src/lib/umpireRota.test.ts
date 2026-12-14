import { describe, expect, it } from "vitest";
import {
  courtOptions,
  doubleBookedSlotIds,
  doubleBookingMessage,
  findDoubleBookings,
  groupSlotsByCourt,
  normaliseCourt,
  rotaCourtLabel,
  runningSlot,
  slotState,
  slotTimeLabel,
  slotsOverlap,
  suggestSlotTimes,
  upcomingSlotsFor,
  validateSlot,
  type RotaSlot,
} from "./umpireRota";

// 15 Dec 2026, 12:00 IST = 06:30 UTC
const NOW = "2026-12-15T06:30:00.000Z";
const ist = (day: string, hm: string) => `${day}T${hm}:00+05:30`;

let n = 0;
function slot(p: Partial<RotaSlot>): RotaSlot {
  n += 1;
  return {
    id: p.id ?? `s${n}`,
    tournament_id: p.tournament_id ?? "t1",
    user_id: p.user_id === undefined ? "u1" : p.user_id,
    court: p.court === undefined ? "1" : p.court,
    start_time: p.start_time === undefined ? ist("2026-12-15", "10:00") : p.start_time,
    end_time: p.end_time === undefined ? ist("2026-12-15", "12:00") : p.end_time,
    note: p.note ?? null,
  };
}

describe("courts", () => {
  it("stores and labels a court by its key", () => {
    expect(normaliseCourt("Court 2")).toBe("2");
    expect(normaliseCourt("C2")).toBe("2");
    expect(normaliseCourt(" 2 ")).toBe("2");
    expect(normaliseCourt("")).toBeNull();
    expect(normaliseCourt("TBD")).toBeNull();
    expect(rotaCourtLabel("C3")).toBe("Court 3");
    expect(rotaCourtLabel("Main hall")).toBe("Main hall");
    expect(rotaCourtLabel(null)).toBe("Any court");
  });

  it("lists a tournament's courts once each, numbered first", () => {
    expect(courtOptions(["C2", "1", "Court 1", null, "10", "Main hall", "2", "tbd"])).toEqual(["1", "2", "10", "Main hall"]);
  });
});

describe("double bookings", () => {
  it("treats touching slots as free and shared time as an overlap", () => {
    const a = slot({ start_time: ist("2026-12-15", "10:00"), end_time: ist("2026-12-15", "12:00") });
    const b = slot({ start_time: ist("2026-12-15", "12:00"), end_time: ist("2026-12-15", "14:00") });
    const c = slot({ start_time: ist("2026-12-15", "11:30"), end_time: ist("2026-12-15", "13:00") });
    expect(slotsOverlap(a, b)).toBe(false);
    expect(slotsOverlap(a, c)).toBe(true);
    expect(slotsOverlap(a, { start_time: null, end_time: null })).toBe(false);
  });

  it("finds the same official on two courts at once, not two officials", () => {
    const a = slot({ id: "a", user_id: "u1", court: "1" });
    const b = slot({ id: "b", user_id: "u1", court: "C2", start_time: ist("2026-12-15", "11:00"), end_time: ist("2026-12-15", "13:00") });
    const c = slot({ id: "c", user_id: "u2", court: "Court 1" });
    const d = slot({ id: "d", user_id: "u1", start_time: ist("2026-12-15", "13:00"), end_time: ist("2026-12-15", "15:00") });
    const found = findDoubleBookings([b, c, a, d]);
    expect(found).toHaveLength(1);
    expect(found[0].userId).toBe("u1");
    expect(found[0].first.id).toBe("a");
    expect(found[0].second.id).toBe("b");
    expect(doubleBookedSlotIds(found).sort()).toEqual(["a", "b"]);
  });

  it("ignores slots without an official", () => {
    expect(findDoubleBookings([slot({ user_id: null }), slot({ user_id: null })])).toEqual([]);
  });

  it("says where and when the clash is", () => {
    const a = slot({ id: "a", court: "1" });
    const b = slot({ id: "b", court: "C2", start_time: ist("2026-12-15", "11:00"), end_time: ist("2026-12-15", "13:00") });
    const [booking] = findDoubleBookings([a, b]);
    expect(doubleBookingMessage(booking, "Asha", NOW)).toBe("Asha is on Court 1 and Court 2 at the same time (Today, 11:00 am).");
    const [same] = findDoubleBookings([a, slot({ id: "c", court: "Court 1" })]);
    expect(doubleBookingMessage(same, "Asha", NOW)).toBe("Asha is booked twice on Court 1 at the same time (Today, 10:00 am).");
  });
});

describe("slot times and state", () => {
  it("labels a slot in IST", () => {
    expect(slotTimeLabel(slot({}), NOW)).toBe("Today, 10:00 am – 12:00 pm");
    expect(slotTimeLabel(slot({ start_time: ist("2026-12-16", "09:00"), end_time: ist("2026-12-16", "13:30") }), NOW)).toBe("Tomorrow, 9:00 am – 1:30 pm");
    expect(slotTimeLabel(slot({ start_time: ist("2026-12-19", "14:00"), end_time: ist("2026-12-19", "17:00") }), NOW)).toBe("Sat, 19 Dec, 2:00 pm – 5:00 pm");
    expect(slotTimeLabel(slot({ start_time: null }), NOW)).toBe("Time not set");
  });

  it("knows past, running and upcoming", () => {
    expect(slotState(slot({ start_time: ist("2026-12-15", "08:00"), end_time: ist("2026-12-15", "10:00") }), NOW)).toBe("past");
    expect(slotState(slot({ start_time: ist("2026-12-15", "11:00"), end_time: ist("2026-12-15", "13:00") }), NOW)).toBe("running");
    expect(slotState(slot({ start_time: ist("2026-12-15", "12:00"), end_time: ist("2026-12-15", "13:00") }), NOW)).toBe("running");
    expect(slotState(slot({ start_time: ist("2026-12-15", "11:00"), end_time: ist("2026-12-15", "12:00") }), NOW)).toBe("past");
    expect(slotState(slot({ start_time: ist("2026-12-15", "14:00"), end_time: ist("2026-12-15", "16:00") }), NOW)).toBe("upcoming");
    // No end: runs to the end of its IST day.
    expect(slotState(slot({ start_time: ist("2026-12-15", "09:00"), end_time: null }), NOW)).toBe("running");
    expect(slotState(slot({ start_time: ist("2026-12-14", "09:00"), end_time: null }), NOW)).toBe("past");
  });

  it("lists my running and upcoming slots, soonest first", () => {
    const past = slot({ id: "past", start_time: ist("2026-12-15", "08:00"), end_time: ist("2026-12-15", "10:00") });
    const later = slot({ id: "later", start_time: ist("2026-12-16", "09:00"), end_time: ist("2026-12-16", "11:00") });
    const now = slot({ id: "now", start_time: ist("2026-12-15", "11:00"), end_time: ist("2026-12-15", "13:00") });
    const other = slot({ id: "other", user_id: "u2", start_time: ist("2026-12-15", "11:00"), end_time: ist("2026-12-15", "13:00") });
    expect(upcomingSlotsFor([later, past, other, now], ["u1"], NOW).map((s) => s.id)).toEqual(["now", "later"]);
    expect(upcomingSlotsFor([later, now], [], NOW)).toEqual([]);
  });

  it("picks the running slot that has a court", () => {
    const anyCourt = slot({ id: "any", court: null, start_time: ist("2026-12-15", "10:00"), end_time: ist("2026-12-15", "14:00") });
    const court2 = slot({ id: "c2", court: "Court 2", start_time: ist("2026-12-15", "11:00"), end_time: ist("2026-12-15", "13:00") });
    expect(runningSlot([anyCourt, court2], NOW)?.id).toBe("c2");
    expect(runningSlot([anyCourt], NOW)).toBeNull();
    expect(runningSlot([], NOW)).toBeNull();
  });
});

describe("grouping by court", () => {
  it("groups the same court however it is written, any court last", () => {
    const groups = groupSlotsByCourt([
      slot({ id: "x", court: null }),
      slot({ id: "b", court: "C2", start_time: ist("2026-12-15", "14:00"), end_time: ist("2026-12-15", "16:00") }),
      slot({ id: "a", court: "Court 2" }),
      slot({ id: "c", court: "10" }),
      slot({ id: "d", court: "1" }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["Court 1", "Court 2", "Court 10", "Any court"]);
    expect(groups[1].key).toBe("2");
    expect(groups[1].slots.map((s) => s.id)).toEqual(["a", "b"]);
    expect(groups[3].key).toBeNull();
  });
});

describe("the slot form", () => {
  const start = ist("2026-12-15", "14:00");
  it("needs an official, both times and a sensible length", () => {
    expect(validateSlot({ userId: "", start, end: ist("2026-12-15", "16:00") })).toBe("Pick an official");
    expect(validateSlot({ userId: "u1", start: null, end: ist("2026-12-15", "16:00") })).toBe("Pick a start time");
    expect(validateSlot({ userId: "u1", start, end: null })).toBe("Pick an end time");
    expect(validateSlot({ userId: "u1", start, end: start })).toBe("The slot must end after it starts");
    expect(validateSlot({ userId: "u1", start, end: ist("2026-12-16", "04:00") })).toBe("A slot can be at most 12 hours long");
    expect(validateSlot({ userId: "u1", start, end: ist("2026-12-15", "16:00") })).toBeNull();
  });

  it("suggests the next full IST hour, or right after the court's last slot", () => {
    expect(suggestSlotTimes([], "1", NOW)).toEqual({
      start: "2026-12-15T07:30:00.000Z", // 13:00 IST
      end: "2026-12-15T09:30:00.000Z",
    });
    const onCourt1 = slot({ court: "C1", start_time: ist("2026-12-15", "12:00"), end_time: ist("2026-12-15", "15:00") });
    expect(suggestSlotTimes([onCourt1], "Court 1", NOW).start).toBe("2026-12-15T09:30:00.000Z");
    expect(suggestSlotTimes([onCourt1], "2", NOW).start).toBe("2026-12-15T07:30:00.000Z");
  });
});
