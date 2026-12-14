import type { CourtReservation, BookingDisplayItem, Holiday, ScheduledMatch } from "./courtSchedule.types";
import { DAY_START_MINUTES, DAY_END_MINUTES, TOTAL_MINUTES, formatTime12h, timeStrToMinutes } from "./courtSchedule.utils";
import { addDays, formatDate, formatMonthYear, formatTime, formatWeekday, istDayKey, istParts, todayIST, toTimestamp } from "@/lib/dates";

// Pure computations behind the Court Schedule card (date strip, timeline
// groups, per-court bookings and status text).

// Scrollable date strip spanning past 30 days to next 120 days (infinite left & right navigation)
export function buildQuickDays(holidays: Holiday[], reservations: CourtReservation[], matches: ScheduledMatch[]) {
  const list = [];
  const baseDay = todayIST();
  for (let i = -30; i <= 120; i++) {
    const isoDate = addDays(baseDay, i);
    const dayName =
      i === 0
        ? "Today"
        : i === 1
        ? "Tomorrow"
        : i === -1
        ? "Yesterday"
        : formatWeekday(isoDate);
    const formattedDate = formatDate(isoDate, { year: "never" });
    const holiday = holidays.find((h) => h.date === isoDate);

    // Check if any reservation or match is booked on this date
    const resCount = reservations.filter((r) => r.date === isoDate).length;
    const matchCount = matches.filter((m) => {
      if (!m.scheduled_at) return false;
      return istDayKey(m.scheduled_at) === isoDate;
    }).length;
    const totalBookings = resCount + matchCount;

    list.push({
      dateStr: isoDate,
      dayName,
      formattedDate,
      isHoliday: !!holiday,
      holidayName: holiday?.name,
      bookingCount: totalBookings,
      isToday: i === 0,
    });
  }
  return list;
}

// Combined Chronological Timeline Groups (Month-by-Month) for Timeline Modal
export function buildTimelineGroups(
  reservations: CourtReservation[],
  holidays: Holiday[],
  timelineFilter: "all" | "tournaments" | "holidays",
) {
  interface TimelineEventItem {
    id: string;
    type: "booking" | "holiday";
    date: string;
    title: string;
    subtitle?: string;
    department?: string;
    courts?: string[];
    startTime?: string;
    endTime?: string;
    monthKey: string;
    monthLabel: string;
  }

  const items: TimelineEventItem[] = [];

  reservations.forEach((r) => {
    const monthKey = r.date.substring(0, 7);
    const monthLabel = formatMonthYear(r.date);
    items.push({
      id: `res-${r.id}`,
      type: "booking",
      date: r.date,
      title: r.tournament_name,
      department: r.department,
      courts: r.courts,
      startTime: r.start_time,
      endTime: r.end_time,
      monthKey,
      monthLabel,
    });
  });

  holidays.forEach((h) => {
    const monthKey = h.date.substring(0, 7);
    const monthLabel = formatMonthYear(h.date);
    items.push({
      id: `hol-${h.date}-${h.name}`,
      type: "holiday",
      date: h.date,
      title: h.name,
      subtitle: "Gymkhana Facility Closed All Day",
      monthKey,
      monthLabel,
    });
  });

  // Reverse chronological order: newest / latest first
  items.sort((a, b) => {
    if (a.date !== b.date) {
      return b.date.localeCompare(a.date);
    }
    return (b.startTime || "").localeCompare(a.startTime || "");
  });

  const filtered = items.filter((item) => {
    if (timelineFilter === "tournaments" && item.type !== "booking") return false;
    if (timelineFilter === "holidays" && item.type !== "holiday") return false;
    return true;
  });

  const groups: {
    monthKey: string;
    monthLabel: string;
    items: TimelineEventItem[];
    bookingCount: number;
    holidayCount: number;
  }[] = [];

  const groupMap = new Map<string, {
    monthKey: string;
    monthLabel: string;
    items: TimelineEventItem[];
    bookingCount: number;
    holidayCount: number;
  }>();

  filtered.forEach((item) => {
    if (!groupMap.has(item.monthKey)) {
      const newGroup = {
        monthKey: item.monthKey,
        monthLabel: item.monthLabel,
        items: [],
        bookingCount: 0,
        holidayCount: 0,
      };
      groupMap.set(item.monthKey, newGroup);
      groups.push(newGroup);
    }
    const g = groupMap.get(item.monthKey)!;
    g.items.push(item);
    if (item.type === "booking") g.bookingCount++;
    else g.holidayCount++;
  });

  return groups;
}

// Compute all booked segments for a court on the selected date
export function computeCourtBookings(
  courtNum: number,
  matches: ScheduledMatch[],
  reservations: CourtReservation[],
  selectedDate: string,
): BookingDisplayItem[] {
  const list: BookingDisplayItem[] = [];

  // 1. Matches from tournament_matches
  matches
    .filter((m) => m.court_number === String(courtNum) && m.scheduled_at)
    .forEach((m) => {
      // Position on the IST day's timeline, whatever the device's zone.
      const p = istParts(m.scheduled_at)!;
      const startMin = p.hour * 60 + p.minute;
      const clampedStart = Math.max(DAY_START_MINUTES, Math.min(DAY_END_MINUTES, startMin));
      const endMin = Math.min(DAY_END_MINUTES, clampedStart + 45);

      const offset = clampedStart - DAY_START_MINUTES;
      const duration = Math.max(30, endMin - clampedStart);

      const leftPercent = (offset / TOTAL_MINUTES) * 100;
      const widthPercent = (duration / TOTAL_MINUTES) * 100;

      const start = toTimestamp(m.scheduled_at);
      const startStr = formatTime(start);
      const endStr = formatTime(start + 45 * 60000);

      list.push({
        id: m.id,
        title: m.tournament_name || "Tournament Match",
        subtitle: m.category || m.match_code,
        courts: [String(courtNum)],
        startTimeStr: startStr,
        endTimeStr: endStr,
        leftPercent,
        widthPercent: Math.min(widthPercent, 100 - leftPercent),
        isManual: false,
      });
    });

  // 2. Reservations from site_data
  reservations
    .filter((r) => r.date === selectedDate && r.courts.includes(String(courtNum)))
    .forEach((r) => {
      const startMin = timeStrToMinutes(r.start_time);
      const endMin = timeStrToMinutes(r.end_time);

      const clampedStart = Math.max(DAY_START_MINUTES, Math.min(DAY_END_MINUTES, startMin));
      const clampedEnd = Math.max(clampedStart + 15, Math.min(DAY_END_MINUTES, endMin));

      const offset = clampedStart - DAY_START_MINUTES;
      const duration = clampedEnd - clampedStart;

      const leftPercent = (offset / TOTAL_MINUTES) * 100;
      const widthPercent = (duration / TOTAL_MINUTES) * 100;

      list.push({
        id: r.id,
        title: r.tournament_name,
        subtitle: r.department ? `${r.department} Department` : undefined,
        department: r.department,
        courts: r.courts,
        date: r.date,
        startTimeStr: r.start_time,
        endTimeStr: r.end_time,
        leftPercent,
        widthPercent: Math.min(widthPercent, 100 - leftPercent),
        isManual: true,
      });
    });

  return list;
}

// Helper to get formatted status text for a specific court
export function buildCourtStatusInfo(
  courtNum: number,
  currentHoliday: Holiday | null,
  getCourtBookings: (courtNum: number) => BookingDisplayItem[],
) {
  if (currentHoliday) {
    return {
      isHoliday: true,
      isBooked: false,
      summary: `Facility is closed for ${currentHoliday.name}.`,
      detail: "No matches or play permitted today.",
    };
  }

  const bookings = getCourtBookings(courtNum);
  if (bookings.length === 0) {
    return {
      isHoliday: false,
      isBooked: false,
      summary: "Court is open to play for users",
      detail: "Available full day from 6:00 AM to 10:20 PM.",
    };
  }

  // Build natural sentence: e.g. "C1 is booked from 9:30 AM to 7:00 PM for Faculty Club"
  const timeSpans = bookings.map(
    (b) => `${formatTime12h(b.startTimeStr)} to ${formatTime12h(b.endTimeStr)}`
  );
  const timesJoined =
    timeSpans.length === 1
      ? timeSpans[0]
      : timeSpans.slice(0, -1).join(", ") + " and " + timeSpans[timeSpans.length - 1];

  const depts = Array.from(new Set(bookings.map((b) => b.department).filter(Boolean)));
  const tournaments = Array.from(new Set(bookings.map((b) => b.title)));

  let who = "";
  if (depts.length === 1) {
    who = `for ${depts[0]} department`;
  } else if (tournaments.length === 1) {
    who = `for ${tournaments[0]}`;
  } else {
    who = `for scheduled department events`;
  }

  return {
    isHoliday: false,
    isBooked: true,
    summary: `Court C${courtNum} is booked from ${timesJoined} ${who}`,
    detail: "All other hours are open to play for users (6:00 AM – 10:20 PM).",
  };
}

// Dynamic status text for the bottom status bar
export function buildScheduleSummary(
  currentHoliday: Holiday | null,
  getCourtBookings: (courtNum: number) => BookingDisplayItem[],
) {
  if (currentHoliday) {
    return {
      isHoliday: true,
      text: `Facility is closed all day for ${currentHoliday.name}. All 3 courts are closed.`,
    };
  }

  const courtBookingsMap: Record<number, string[]> = { 1: [], 2: [], 3: [] };

  [1, 2, 3].forEach((cNum) => {
    const items = getCourtBookings(cNum);
    items.forEach((item) => {
      courtBookingsMap[cNum].push(
        `${formatTime12h(item.startTimeStr)} to ${formatTime12h(item.endTimeStr)}${
          item.department ? ` for ${item.department} department` : ` for ${item.title}`
        }`
      );
    });
  });

  const bookedCourts = [1, 2, 3].filter((c) => courtBookingsMap[c].length > 0);

  if (bookedCourts.length === 0) {
    return {
      isHoliday: false,
      allOpen: true,
      text: "All 3 courts are fully open to play for users today.",
      subtext: "Operating Hours: 6:00 AM – 10:20 PM.",
    };
  }

  const bookingLines = bookedCourts.map((c) => {
    return `Court C${c} is booked from ${courtBookingsMap[c].join(" and ")}`;
  });

  const freeCourts = [1, 2, 3].filter((c) => !bookedCourts.includes(c));
  const freeText =
    freeCourts.length > 0
      ? `Court ${freeCourts.map((c) => `C${c}`).join(" & ")} remain${
          freeCourts.length === 1 ? "s" : ""
        } open to play for users.`
      : "";

  return {
    isHoliday: false,
    allOpen: false,
    text: `${bookingLines.join(". ")}.`,
    subtext: freeText,
  };
}

export type QuickDay = ReturnType<typeof buildQuickDays>[number];

export type ScheduleSummary = ReturnType<typeof buildScheduleSummary>;
