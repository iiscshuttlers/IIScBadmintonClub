import { afterAll, describe, expect, it } from "vitest";
import {
  addDays,
  currentYearIST,
  daysBetween,
  daysInMonth,
  fileDateStamp,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatMonth,
  formatMonthYear,
  formatRelative,
  formatTime,
  formatWeekday,
  fromDateAndTimeInputs,
  fromDateTimeInputValue,
  generatedAtLabel,
  isDateOnly,
  istDayEnd,
  istDayKey,
  istDayStart,
  istParts,
  istWallTime,
  monthName,
  toDate,
  toDateInputValue,
  toDateTimeInputValue,
  toTimeInputValue,
  toTimestamp,
  todayIST,
} from "./dates";

// 2026-12-04T18:29Z is still 4 Dec 23:59 IST; 2026-12-04T18:30Z is 5 Dec 00:00 IST.
const LAST_MINUTE_4_DEC = "2026-12-04T18:29:00.000Z";
const MIDNIGHT_5_DEC = "2026-12-04T18:30:00.000Z";

// Device zones the app must ignore: far west, far east, UTC, half-hour and IST itself.
const ZONES = ["UTC", "America/Los_Angeles", "Pacific/Pago_Pago", "Pacific/Kiritimati", "Australia/Adelaide", "Europe/London", "Asia/Kolkata"];
const ORIGINAL_TZ = process.env.TZ;
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/** Runs `fn` with the process (device) time zone set to each zone in turn. */
function inEveryZone(fn: (zone: string) => void) {
  for (const zone of ZONES) {
    process.env.TZ = zone;
    fn(zone);
  }
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
}

describe("device time zone really changes in these tests", () => {
  it("local getters move with process.env.TZ", () => {
    const hours = new Set<number>();
    inEveryZone(() => hours.add(new Date(MIDNIGHT_5_DEC).getHours()));
    expect(hours.size).toBeGreaterThan(3);
  });
});

describe("IST day boundaries, in every device zone", () => {
  it("18:29Z is still the 4th, 18:30Z is the 5th", () => {
    inEveryZone((zone) => {
      expect(istDayKey(LAST_MINUTE_4_DEC), zone).toBe("2026-12-04");
      expect(istDayKey(MIDNIGHT_5_DEC), zone).toBe("2026-12-05");
      expect(formatDate(LAST_MINUTE_4_DEC), zone).toBe("4 Dec 2026");
      expect(formatTime(LAST_MINUTE_4_DEC), zone).toBe("11:59 pm");
      expect(formatDate(MIDNIGHT_5_DEC), zone).toBe("5 Dec 2026");
      expect(formatTime(MIDNIGHT_5_DEC), zone).toBe("12:00 am");
      expect(formatDateTime(MIDNIGHT_5_DEC), zone).toBe("5 Dec 2026, 12:00 am");
    });
  });

  it("todayIST is yesterday's UTC date only after 18:30Z", () => {
    inEveryZone((zone) => {
      // 00:10 IST on 5 Dec is still 4 Dec in UTC: toISOString().slice(0, 10) would say the 4th.
      expect(todayIST(new Date("2026-12-04T18:40:00Z")), zone).toBe("2026-12-05");
      expect(todayIST(new Date("2026-12-05T18:29:59Z")), zone).toBe("2026-12-05");
      expect(fileDateStamp(new Date("2026-12-04T18:40:00Z")), zone).toBe("2026-12-05");
    });
  });

  it("istParts replaces local getters", () => {
    inEveryZone((zone) => {
      expect(istParts("2026-12-05T13:00:00Z"), zone).toEqual({
        year: 2026, month: 12, day: 5, hour: 18, minute: 30, second: 0, weekday: 6,
      });
      expect(istParts("2026-12-31T18:30:00Z")?.year, zone).toBe(2027);
    });
  });
});

describe("date-only values are IST calendar dates, never shifted", () => {
  it("formats the same day in every zone and has no time", () => {
    inEveryZone((zone) => {
      expect(formatDate("2026-12-05"), zone).toBe("5 Dec 2026");
      expect(istDayKey("2026-12-05"), zone).toBe("2026-12-05");
      expect(toDateInputValue("2026-12-05"), zone).toBe("2026-12-05");
      expect(formatWeekday("2026-12-05"), zone).toBe("Sat");
      expect(toDate("2026-12-05")?.toISOString(), zone).toBe("2026-12-04T18:30:00.000Z");
    });
  });

  it("recognises date-only strings and rejects impossible dates", () => {
    expect(isDateOnly("2026-12-05")).toBe(true);
    expect(isDateOnly("2026-12-05T10:00:00Z")).toBe(false);
    expect(toDate("2026-02-31")).toBeNull();
    expect(istDayKey("2026-13-01")).toBeNull();
    expect(toDate("not a date")).toBeNull();
    expect(toDate(null)).toBeNull();
    expect(toDate("")).toBeNull();
    expect(formatDate(undefined)).toBe("");
    expect(formatTime("garbage")).toBe("");
  });

  it("sorts a date-only value as its whole IST day when asked", () => {
    inEveryZone((zone) => {
      const notice = toTimestamp("2026-12-05", { dateOnlyAt: "end" });
      const post = toTimestamp("2026-12-05T00:30:00Z"); // 6:00 am IST on the 5th
      expect(notice > post, zone).toBe(true);
      expect(toTimestamp("2026-12-05") < post, zone).toBe(true);
      expect(toTimestamp("2026-12-06", { dateOnlyAt: "end" }) > notice, zone).toBe(true);
      // Instants are unaffected by dateOnlyAt.
      expect(toTimestamp(post, { dateOnlyAt: "end" })).toBe(post);
    });
    expect(Number.isNaN(toTimestamp(null))).toBe(true);
  });
});

describe("zone-less date-times are IST wall time", () => {
  it("reads input-style strings as IST", () => {
    inEveryZone((zone) => {
      expect(toDate("2026-12-05T18:30")?.toISOString(), zone).toBe("2026-12-05T13:00:00.000Z");
      expect(toDate("2026-12-05 18:30:15")?.toISOString(), zone).toBe("2026-12-05T13:00:15.000Z");
      expect(formatTime("2026-12-05T18:30"), zone).toBe("6:30 pm");
    });
  });
});

describe("formatting", () => {
  it("formats dates in en-IN order with short months", () => {
    expect(formatDate("2026-09-05")).toBe("5 Sep 2026");
    expect(formatDate("2026-12-05", { month: "long" })).toBe("5 December 2026");
    expect(formatDate("2026-12-05", { weekday: "short" })).toBe("Sat, 5 Dec 2026");
    expect(formatDate("2026-12-05", { weekday: "long", year: "never" })).toBe("Saturday, 5 Dec");
    expect(formatDate("2026-12-05", { year: "auto", now: "2026-01-01" })).toBe("5 Dec");
    expect(formatDate("2025-12-05", { year: "auto", now: "2026-01-01" })).toBe("5 Dec 2025");
    // "auto" compares with the IST year: 31 Dec 19:00Z is already 2027 in India.
    expect(formatDate("2027-01-01", { year: "auto", now: "2026-12-31T19:00:00Z" })).toBe("1 Jan");
  });

  it("formats times with lower-case am/pm or 24h", () => {
    expect(formatTime("2026-12-05T06:30:00Z")).toBe("12:00 pm");
    expect(formatTime("2026-12-05T01:05:09Z")).toBe("6:35 am");
    expect(formatTime("2026-12-05T13:00:00Z", { clock: "24h" })).toBe("18:30");
    expect(formatTime("2026-12-05T13:00:09Z", { clock: "24h", seconds: true })).toBe("18:30:09");
    expect(formatTime("2026-12-05T13:00:09Z", { seconds: true })).toBe("6:30:09 pm");
    // Plain wall times (court booking slots) are shown as is.
    expect(formatTime("18:00")).toBe("6:00 pm");
    expect(formatTime("07:15:00")).toBe("7:15 am");
    expect(formatTime("00:00")).toBe("12:00 am");
    expect(formatTime(Date.parse("2026-12-05T13:00:00Z"))).toBe("6:30 pm");
  });

  it("formats date-times", () => {
    expect(formatDateTime("2026-12-05T13:00:00Z")).toBe("5 Dec 2026, 6:30 pm");
    expect(formatDateTime("2026-12-05T13:00:00Z", { year: "never", weekday: "short" })).toBe("Sat, 5 Dec, 6:30 pm");
    expect(formatDateTime("2026-12-05T13:00:00Z", { clock: "24h" })).toBe("5 Dec 2026, 18:30");
    expect(generatedAtLabel(new Date("2026-12-05T13:00:00Z"))).toBe("5 Dec 2026, 6:30 pm IST");
  });

  it("formats weekdays and months", () => {
    expect(formatWeekday("2026-12-05T13:00:00Z", "long")).toBe("Saturday");
    expect(formatWeekday(LAST_MINUTE_4_DEC)).toBe("Fri");
    expect(formatMonth("2026-12-05")).toBe("Dec");
    expect(formatMonth("2026-12-05", "long")).toBe("December");
    expect(formatMonthYear("2026-12-05")).toBe("December 2026");
    expect(formatMonthYear("2026-12-05", "short")).toBe("Dec 2026");
    expect(monthName(1)).toBe("Jan");
    expect(monthName(12, "long")).toBe("December");
    expect(monthName(13)).toBe("");
  });

  it("formats date ranges without repeats", () => {
    expect(formatDateRange("2026-10-16", "2026-10-18")).toBe("16–18 Oct 2026");
    expect(formatDateRange("2026-11-28", "2026-12-02")).toBe("28 Nov – 2 Dec 2026");
    expect(formatDateRange("2026-12-30", "2027-01-02")).toBe("30 Dec 2026 – 2 Jan 2027");
    expect(formatDateRange("2026-10-16", "2026-10-16")).toBe("16 Oct 2026");
    expect(formatDateRange("2026-10-16", null)).toBe("16 Oct 2026");
    expect(formatDateRange(null, "2026-10-18")).toBe("18 Oct 2026");
    expect(formatDateRange(null, undefined)).toBeNull();
    inEveryZone((zone) => {
      expect(formatDateRange("2026-10-16", "2026-10-18"), zone).toBe("16–18 Oct 2026");
    });
  });

  it("formats relative times", () => {
    const now = "2026-12-05T13:00:00Z"; // 6:30 pm IST, Sat 5 Dec
    expect(formatRelative("2026-12-05T12:59:30Z", now)).toBe("just now");
    expect(formatRelative("2026-12-05T12:55:00Z", now)).toBe("5 min ago");
    expect(formatRelative("2026-12-05T10:00:00Z", now)).toBe("3 h ago");
    expect(formatRelative("2026-12-05T13:05:00Z", now)).toBe("in 5 min");
    expect(formatRelative("2026-12-04T10:00:00Z", now)).toBe("yesterday");
    expect(formatRelative("2026-12-06T10:00:00Z", now)).toBe("tomorrow");
    expect(formatRelative("2026-12-01T10:00:00Z", now)).toBe("4 days ago");
    expect(formatRelative("2026-11-01T10:00:00Z", now)).toBe("1 Nov");
    expect(formatRelative("2025-11-01T10:00:00Z", now)).toBe("1 Nov 2025");
    expect(formatRelative(null, now)).toBe("");
  });
});

describe("calendar arithmetic", () => {
  it("adds days across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays(MIDNIGHT_5_DEC, 1)).toBe("2026-12-06");
    expect(addDays(null, 1)).toBe("");
  });

  it("counts IST days between values", () => {
    expect(daysBetween("2026-12-05", "2026-12-08")).toBe(3);
    expect(daysBetween(LAST_MINUTE_4_DEC, MIDNIGHT_5_DEC)).toBe(1);
    expect(daysBetween("2026-12-08", "2026-12-05")).toBe(-3);
    expect(Number.isNaN(daysBetween(null, "2026-12-05"))).toBe(true);
  });

  it("gives IST day bounds as instants", () => {
    inEveryZone((zone) => {
      expect(istDayStart("2026-12-05T13:00:00Z")?.toISOString(), zone).toBe("2026-12-04T18:30:00.000Z");
      expect(istDayEnd("2026-12-05")?.toISOString(), zone).toBe("2026-12-05T18:29:59.999Z");
    });
  });

  it("knows month lengths and the IST year", () => {
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 12)).toBe(31);
    expect(currentYearIST("2026-12-31T18:30:00Z")).toBe(2027);
    expect(istWallTime(2026, 12, 5, 18, 30).toISOString()).toBe("2026-12-05T13:00:00.000Z");
  });
});

describe("form inputs read and write IST", () => {
  it("fills inputs with IST wall time in every zone", () => {
    inEveryZone((zone) => {
      expect(toDateTimeInputValue("2026-12-05T13:00:00Z"), zone).toBe("2026-12-05T18:30");
      expect(toDateTimeInputValue(MIDNIGHT_5_DEC), zone).toBe("2026-12-05T00:00");
      expect(toTimeInputValue("2026-12-05T13:00:00Z"), zone).toBe("18:30");
      expect(toDateInputValue(LAST_MINUTE_4_DEC), zone).toBe("2026-12-04");
    });
    expect(toTimeInputValue("7:05")).toBe("07:05");
    expect(toDateTimeInputValue(null)).toBe("");
    expect(toDateInputValue(undefined)).toBe("");
  });

  it("reads typed values as IST in every zone", () => {
    inEveryZone((zone) => {
      expect(fromDateTimeInputValue("2026-12-05T18:30"), zone).toBe("2026-12-05T13:00:00.000Z");
      expect(fromDateTimeInputValue("2026-12-05T00:00"), zone).toBe("2026-12-04T18:30:00.000Z");
      expect(fromDateAndTimeInputs("2026-12-05", "18:30"), zone).toBe("2026-12-05T13:00:00.000Z");
      expect(fromDateAndTimeInputs("2026-12-05", ""), zone).toBe("2026-12-04T18:30:00.000Z");
    });
    expect(fromDateTimeInputValue("")).toBeNull();
    expect(fromDateTimeInputValue("2026-12-05T13:00:00Z")).toBeNull();
    expect(fromDateTimeInputValue("2026-02-30T10:00")).toBeNull();
    expect(fromDateAndTimeInputs("", "10:00")).toBeNull();
    expect(fromDateAndTimeInputs("2026-12-05", "25:00")).toBeNull();
  });

  it("round-trips an instant through a datetime-local value", () => {
    inEveryZone((zone) => {
      const iso = "2026-12-05T04:45:00.000Z";
      expect(fromDateTimeInputValue(toDateTimeInputValue(iso)), zone).toBe(iso);
    });
  });
});
