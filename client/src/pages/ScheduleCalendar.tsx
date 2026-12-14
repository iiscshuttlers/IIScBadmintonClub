import { matchPath, tournamentLink } from "@/lib/tournamentRoutes";
import { useEffect, useState } from "react";
import { fetchSiteData } from "@/lib/siteData";
import { cssVar, cssVarAlpha } from "@/lib/themeColors";
import { fetchTournamentConfig, getTournaments } from "@/lib/tournaments";
import { tournamentService } from "@/services/tournamentService";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, CardContent } from "@/components/ui/card";
import {
  CalendarDays,
  MapPin,
  Clock,
  ArrowRight,
  ExternalLink,
  Trophy,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { motion } from "framer-motion";
import { Link } from "wouter";
import { ScheduleView } from "@/pages/ScheduleView";
import { friendlySlotLabel } from "@/lib/slotLabel";
import { addDays, currentYearIST, formatDate, formatDateRange, formatMonth, formatTime, formatWeekday, istDayKey, istParts, todayIST, toTimestamp } from "@/lib/dates";

interface CalendarEvent {
  date: string;
  endDate?: string;
  title: string;
  link?: string;
  registrationDeadline?: string;
  time?: string;
  location?: string;
  type?: "event" | "holiday";
  url?: string;
}

interface Holiday {
  date: string;
  name: string;
}

const HOLIDAY_COLORS = [
  {
    bg: "bg-danger/10",
    border: "border-danger/40",
    text: "text-danger",
    textDark: "text-danger",
    badge: "bg-danger/10 text-danger",
    solid: "bg-danger",
    hex: cssVar("danger"),
    hexBg: cssVarAlpha("danger", 0.1),
  },
  {
    bg: "bg-individual/10",
    border: "border-individual/40",
    text: "text-individual",
    textDark: "text-individual",
    badge:
      "bg-individual/10 text-individual",
    solid: "bg-individual",
    hex: cssVar("individual"),
    hexBg: cssVarAlpha("individual", 0.1),
  },
  {
    bg: "bg-warning/10",
    border: "border-warning/40",
    text: "text-warning",
    textDark: "text-warning",
    badge:
      "bg-warning/10 text-warning",
    solid: "bg-warning",
    hex: cssVar("warning"),
    hexBg: cssVarAlpha("warning", 0.1),
  },
  {
    bg: "bg-accent/10",
    border: "border-accent/40",
    text: "text-accent",
    textDark: "text-accent",
    badge: "bg-accent/10 text-accent",
    solid: "bg-accent",
    hex: cssVar("accent"),
    hexBg: cssVarAlpha("accent", 0.1),
  },
  {
    bg: "bg-individual/10",
    border: "border-individual/40",
    text: "text-individual",
    textDark: "text-individual",
    badge:
      "bg-individual/10 text-individual",
    solid: "bg-individual",
    hex: cssVar("individual"),
    hexBg: cssVarAlpha("individual", 0.1),
  },
];

function getHolidayColorIndex(title: string) {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = title.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash) % HOLIDAY_COLORS.length;
}

function getHolidayColor(title: string) {
  return HOLIDAY_COLORS[getHolidayColorIndex(title)];
}

/**
 * react-day-picker lays its grid out in device-local days, so an IST day is
 * handed to it as that calendar date at local midnight and read back with the
 * local getters. The calendar then shows IST days whatever the device's zone.
 */
function pickerDate(day: string | null | undefined): Date | undefined {
  const key = istDayKey(day);
  if (!key) return undefined;
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function pickerDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const pickerDates = (days: (string | null | undefined)[]): Date[] =>
  days.map(pickerDate).filter((d): d is Date => !!d);

/** Calendar entries carry IST "YYYY-MM-DD" days so plain string comparisons work. */
const dayOf = (value: string | undefined): string | undefined => (value ? istDayKey(value) ?? value : undefined);

function dateFilterHasMatches(tData: any, date: string) {
  if (!tData || !tData.matches) return false;
  const allM = Object.entries(tData.matches).flatMap(
    ([format, matches]: [string, any]) =>
      (matches as any[]).map((m) => ({ ...m, format })),
  );
  return allM.some(m => {
    if (!m.Date) return false;
    // Support YYYY-MM-DD, DD/MM/YYYY, etc. by parsing the date string
    try {
      // If it's already YYYY-MM-DD and matches exactly
      if (m.Date === date) return true;
      // ISO dates and timestamps: their IST day.
      if (/^\d{4}-\d{2}-\d{2}/.test(m.Date)) return istDayKey(m.Date) === date;
      // Legacy free-text dates ("12/05/2026") parse as a local wall date; read them back the same way.
      const d = new Date(m.Date);
      if (isNaN(d.getTime())) return false;
      return pickerDay(d) === date;
    } catch {
      return false;
    }
  });
}

export default function ScheduleCalendar() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(() =>
    pickerDate(todayIST()),
  );
  const [loading, setLoading] = useState(true);
  const [tournamentData, setTournamentData] = useState<Record<string, unknown> | null>(null);
  const [showHolidays, setShowHolidays] = useState(true);
  const [showComingUp, setShowComingUp] = useState(true);
  const [showDetails, setShowDetails] = useState(true);

  useEffect(() => {
    async function loadEvents() {
      try {
        const [eventsData, holidaysData, dbTournaments, scheduledMatches, tourneyCfg] = await Promise.all([
          fetchSiteData<CalendarEvent[]>("events", "events.json").catch(() => []),
          fetchSiteData<Holiday[]>("holidays", "holidays.json").catch(() => []),
          getTournaments().catch(() => []),
          tournamentService.fetchScheduledTournamentMatches().catch(() => []),
          fetchTournamentConfig().catch(() => null),
        ]);

        const merged: CalendarEvent[] = (eventsData || []).map((e) => ({
          ...e,
          date: dayOf(e.date) ?? e.date,
          endDate: dayOf(e.endDate),
          registrationDeadline: dayOf(e.registrationDeadline),
        }));
        if (holidaysData) {
          holidaysData.forEach((h) => {
            merged.push({
              date: dayOf(h.date) ?? h.date,
              title: h.name,
              type: "holiday",
              location: "Gymkhana",
            });
          });
        }
        
        if (dbTournaments && dbTournaments.length > 0) {
          dbTournaments.forEach((t: any) => {
            if (t.startDate && t.status !== "draft") {
              merged.push({
                date: dayOf(t.startDate) ?? t.startDate,
                endDate: dayOf(t.endDate || t.startDate),
                title: t.name,
                type: "event",
                location: t.venue || "Gymkhana",
                link: tournamentLink(t),
              });
            }
          });
        }

        if (scheduledMatches && scheduledMatches.length > 0) {
          scheduledMatches.forEach((m: any) => {
            if (!m.scheduled_at) return;
            const matchDate = istDayKey(m.scheduled_at);
            if (!matchDate) return;
            const timeStr = formatTime(m.scheduled_at);
            const title = `${m.category} • ${m.match_code} (${friendlySlotLabel(m.team1_label || 'TBD')} vs ${friendlySlotLabel(m.team2_label || 'TBD')})`;
            
            merged.push({
              date: matchDate,
              title: title,
              time: timeStr,
              type: "event",
              location: m.court_number ? `Court ${m.court_number}` : "Gymkhana",
              link: m.tournaments?.id && m.id ? matchPath(m.tournaments.id, m.id) : undefined,
            });
          });
        }

        setEvents(merged);
      } catch (err) {
        console.error("Failed to load events/holidays:", err);
      } finally {
        setLoading(false);
      }
    }
    loadEvents();
  }, []);

  // The picked calendar cell as an IST YYYY-MM-DD day.
  const selectedDateStr = selectedDate ? pickerDay(selectedDate) : undefined;
  const today = todayIST();

  const selectedEvents = events.filter((e) => {
    if (!selectedDateStr) return false;
    if (e.date === selectedDateStr) return true;
    if (e.endDate && selectedDateStr >= e.date && selectedDateStr <= e.endDate)
      return true;
    if (e.registrationDeadline === selectedDateStr) return true;
    return false;
  });
  // Upcoming until the end of its last IST day.
  const byDate = (a: CalendarEvent, b: CalendarEvent) => (toTimestamp(a.date) || 0) - (toTimestamp(b.date) || 0);
  const upcomingEvents = events
    .filter((e) => (e.endDate || e.date) >= today)
    .sort(byDate);

  const eventStartDates: Date[] = [];
  const eventOngoingDates: Date[] = [];
  events.forEach((e) => {
    if (e.type === "holiday") return;
    const start = pickerDate(e.date);
    if (!start) return;
    eventStartDates.push(start);
    if (e.endDate) {
      // Every IST day after the start up to the end (capped against bad data).
      let day = addDays(e.date, 1);
      for (let i = 0; day && day <= e.endDate && i < 400; i++, day = addDays(day, 1)) {
        const cell = pickerDate(day);
        if (cell) eventOngoingDates.push(cell);
      }
    }
  });

  const deadlineDates = pickerDates(events.map((e) => e.registrationDeadline));

  const holidayEvents = events.filter(e => e.type === "holiday").sort(byDate);

  return (
    <section className="font-sans pb-32 lg:pb-12">
      <div className="container mx-auto px-4 relative z-20 pt-4">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-1.5 h-6 bg-gradient-to-b from-info to-info rounded-full" />
          <h2 className="text-2xl font-black text-foreground">
            Match Calendar
          </h2>
        </div>
        <div className="flex flex-col gap-6">
          {/* Top Row: Calendar & Holidays */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.5fr] gap-6 items-stretch">
            {/* Left: Interactive Calendar */}
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="flex flex-col"
            >
              <Card className="rounded-3xl shadow-xl border-border bg-card/80 backdrop-blur-xl overflow-hidden p-1 sm:p-2 max-w-full h-full flex flex-col justify-center">
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={setSelectedDate}
                today={pickerDate(today)}
                className="w-full max-w-sm mx-auto flex justify-center p-1 [&_.rdp-day]:!aspect-auto [&_.rdp-day]:h-8 sm:[&_.rdp-day]:h-9 [&_.rdp-week]:mt-0 [&_.rdp-month]:gap-1"
                modifiers={{
                  hasEventStart: eventStartDates,
                  hasEventOngoing: eventOngoingDates,
                  hasHoliday_0: events
                    .filter(
                      (e) =>
                        e.type === "holiday" &&
                        getHolidayColorIndex(e.title) === 0,
                    )
                    .map((e) => pickerDate(e.date))
                    .filter((d): d is Date => !!d),
                  hasHoliday_1: events
                    .filter(
                      (e) =>
                        e.type === "holiday" &&
                        getHolidayColorIndex(e.title) === 1,
                    )
                    .map((e) => pickerDate(e.date))
                    .filter((d): d is Date => !!d),
                  hasHoliday_2: events
                    .filter(
                      (e) =>
                        e.type === "holiday" &&
                        getHolidayColorIndex(e.title) === 2,
                    )
                    .map((e) => pickerDate(e.date))
                    .filter((d): d is Date => !!d),
                  hasHoliday_3: events
                    .filter(
                      (e) =>
                        e.type === "holiday" &&
                        getHolidayColorIndex(e.title) === 3,
                    )
                    .map((e) => pickerDate(e.date))
                    .filter((d): d is Date => !!d),
                  hasHoliday_4: events
                    .filter(
                      (e) =>
                        e.type === "holiday" &&
                        getHolidayColorIndex(e.title) === 4,
                    )
                    .map((e) => pickerDate(e.date))
                    .filter((d): d is Date => !!d),
                  hasDeadline: deadlineDates,
                }}
                components={{
                  DayButton: (props) => {
                    const dateStr = pickerDay(props.day.date);
                    const dayEvents = events.filter((e) => {
                      if (e.date === dateStr) return true;
                      if (
                        e.endDate &&
                        dateStr >= e.date &&
                        dateStr <= e.endDate
                      )
                        return true;
                      return false;
                    });

                    if (dayEvents.length > 0) {
                      return (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <div className="w-full h-full relative cursor-pointer">
                              <CalendarDayButton {...props} />
                            </div>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            sideOffset={4}
                            collisionPadding={20}
                            className="z-[100] bg-muted text-foreground border-border-strong w-[85vw] sm:w-[60vw] md:w-auto md:min-w-[15rem] md:max-w-md max-h-[min(70vh,var(--radix-dropdown-menu-content-available-height))] shadow-2xl p-0 rounded-xl flex flex-col !overflow-hidden"
                          >
                            <div className="flex items-center justify-between p-2 border-b border-border-strong bg-muted shrink-0">
                              <span className="text-xs font-bold text-muted-foreground pl-2">
                                {dayEvents.length} Matches
                              </span>
                              <DropdownMenuItem className="p-1.5 rounded-lg hover:bg-muted-strong cursor-pointer focus:bg-muted-strong text-soft h-8 w-8 flex items-center justify-center">
                                <X className="w-4 h-4" />
                              </DropdownMenuItem>
                            </div>
                            <div className="space-y-2 p-2 overflow-y-auto flex-1 overscroll-contain">
                              {dayEvents.map((e, i) => {
                                let catColor = "text-soft";
                                if (e.type !== "holiday") {
                                  const cat = e.title.split(" • ")[0];
                                  if (cat === "MS") catColor = "text-cat-ms";
                                  else if (cat === "MD") catColor = "text-cat-md";
                                  else if (cat === "WS") catColor = "text-cat-ws";
                                  else if (cat === "WD") catColor = "text-cat-wd";
                                  else if (cat === "XD") catColor = "text-cat-xd";
                                }
                                return (
                                  <div
                                    key={i}
                                    className="flex items-start gap-2 py-1"
                                  >
                                    <span
                                      className={`w-2 h-2 mt-1 shrink-0 rounded-full ${e.type === "holiday" ? getHolidayColor(e.title).solid : "bg-primary"}`}
                                    />
                                    <div className="flex flex-col gap-0.5 leading-tight pr-2">
                                      <span className={`font-semibold text-xs ${e.type === "holiday" ? "text-soft" : catColor}`}>
                                        {e.title}
                                      </span>
                                      {e.type !== "holiday" && e.date === dateStr && (
                                        <div className="flex items-center gap-1.5 mt-0.5">
                                          <span className="text-[10px] w-fit bg-info/20 text-info px-1.5 py-0.5 rounded uppercase font-bold">
                                            Starts
                                          </span>
                                          {e.time && (
                                            <span className="text-[10px] text-muted-foreground font-semibold flex items-center gap-1">
                                              <Clock className="w-3 h-3" /> {e.time}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      );
                    }
                    return <CalendarDayButton {...props} />;
                  },
                }}
                modifiersStyles={{
                  hasEventStart: {
                    fontWeight: "900",
                    color: cssVar("info"),
                    backgroundColor: cssVarAlpha("info", 0.15),
                  },
                  hasEventOngoing: {
                    fontWeight: "900",
                    color: cssVar("success"),
                    backgroundColor: cssVarAlpha("success", 0.1),
                  },
                  hasHoliday_0: {
                    fontWeight: "900",
                    color: HOLIDAY_COLORS[0].hex,
                    backgroundColor: HOLIDAY_COLORS[0].hexBg,
                  },
                  hasHoliday_1: {
                    fontWeight: "900",
                    color: HOLIDAY_COLORS[1].hex,
                    backgroundColor: HOLIDAY_COLORS[1].hexBg,
                  },
                  hasHoliday_2: {
                    fontWeight: "900",
                    color: HOLIDAY_COLORS[2].hex,
                    backgroundColor: HOLIDAY_COLORS[2].hexBg,
                  },
                  hasHoliday_3: {
                    fontWeight: "900",
                    color: HOLIDAY_COLORS[3].hex,
                    backgroundColor: HOLIDAY_COLORS[3].hexBg,
                  },
                  hasHoliday_4: {
                    fontWeight: "900",
                    color: HOLIDAY_COLORS[4].hex,
                    backgroundColor: HOLIDAY_COLORS[4].hexBg,
                  },
                  hasDeadline: {
                    fontWeight: "900",
                    color: cssVar("warning"),
                    backgroundColor: cssVarAlpha("warning", 0.2),
                  },
                }}
              />
            </Card>
          </motion.div>
          {/* Right: Gymkhana Holidays Card */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.4 }}
            className="flex flex-col"
          >
            {holidayEvents.length > 0 && (
              <Card className="rounded-3xl shadow-lg border-border bg-card overflow-hidden flex flex-col p-0 gap-0">
                <button 
                  onClick={() => setShowHolidays(!showHolidays)}
                  className="w-full py-2 px-4 border-b border-border flex items-center justify-between bg-danger/10 shrink-0 cursor-pointer hover:bg-danger/15 transition-colors"
                >
                  <h3 className="font-bold text-xs text-danger flex items-center gap-1.5">
                    <CalendarDays className="w-3.5 h-3.5" /> Gymkhana Holidays {currentYearIST()}
                  </h3>
                  {showHolidays ? <ChevronUp className="w-4 h-4 text-danger" /> : <ChevronDown className="w-4 h-4 text-danger" />}
                </button>
                {showHolidays && (
                  <div className="p-2 flex flex-wrap gap-1.5 overflow-y-auto">
                  {holidayEvents.slice(0, 12).map((h, idx) => {
                    // Past once its whole IST day is over.
                    const isPast = h.date < today;
                    const hc = getHolidayColor(h.title);
                    return (
                      <div key={idx} className={`flex-auto min-w-[200px] flex items-center justify-between py-1 px-2.5 rounded-md border ${isPast ? 'opacity-60 grayscale' : ''} ${hc.bg} ${hc.border}`}>
                        <span className={`font-bold text-[11px] truncate mr-2 ${hc.textDark}`}>{h.title}</span>
                        <span className={`text-[10px] font-semibold whitespace-nowrap ${hc.text}`}>{formatDate(h.date, { weekday: "short", year: "never" })}</span>
                      </div>
                    );
                  })}
                  </div>
                )}
              </Card>
            )}
          </motion.div>
        </div>

        {/* Bottom Row: Coming Up & Selected Date Details */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.5fr] gap-6 items-start">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.3 }}
          >
            {/* Upcoming Summary Card */}
            <Card className="rounded-3xl shadow-lg border-border bg-card overflow-hidden p-0 gap-0">
              <button 
                onClick={() => setShowComingUp(!showComingUp)}
                className="w-full py-2 px-4 border-b border-border flex items-center justify-between cursor-pointer hover:bg-muted/50 transition-colors"
              >
                <h3 className="font-bold text-sm text-soft">
                  Coming Up
                </h3>
                {showComingUp ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
              </button>
              {showComingUp && (
                <div className="p-3 grid grid-cols-2 gap-2">
                {loading ? (
                  <div className="animate-pulse flex gap-2">
                    <div className="w-8 h-8 bg-soft rounded" />
                    <div className="flex-1 space-y-1">
                      <div className="h-3 bg-soft rounded w-3/4" />
                      <div className="h-2 bg-soft rounded w-1/2" />
                    </div>
                  </div>
                ) : (
                  upcomingEvents.slice(0, 4).map((e, idx) => {
                    const isHoliday = e.type === "holiday";
                    const holidayColor = isHoliday
                      ? getHolidayColor(e.title)
                      : null;
                    const isMultiDayStart = e.endDate && e.date !== e.endDate;
                    return (
                      <div key={idx} className="flex gap-2 items-center">
                        <div
                          className={`flex flex-col items-center justify-center min-w-10 min-h-10 shrink-0 rounded-xl text-center px-1.5 py-1 border ${
                            isHoliday
                              ? `${holidayColor?.bg} ${holidayColor?.border}`
                              : isMultiDayStart
                                ? "bg-info/10 border-info/40"
                                : "bg-primary/20 border-primary/80"
                          }`}
                        >
                          <span
                            className={`text-[10px] font-black uppercase leading-[1] ${isHoliday ? holidayColor?.text : isMultiDayStart ? "text-info" : "text-primary"}`}
                          >
                            {formatWeekday(e.date)}
                          </span>
                          <span
                            className={`text-[13px] font-black leading-none my-[1px] ${isHoliday ? holidayColor?.textDark : isMultiDayStart ? "text-info" : "text-primary"}`}
                          >
                            {istParts(e.date)?.day}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase leading-[1] ${isHoliday ? holidayColor?.text : isMultiDayStart ? "text-info" : "text-primary"}`}
                          >
                            {formatMonth(e.date)}
                          </span>
                        </div>
                        <div className="flex flex-col justify-center overflow-hidden">
                          <h4 className="font-bold text-xs text-soft line-clamp-1">
                            {e.title}
                          </h4>
                          {e.time ? (
                            <div className="text-[10px] text-muted-foreground flex items-center gap-0.5 mt-0.5 truncate">
                              <Clock className="w-2.5 h-2.5 shrink-0" /> {e.time}
                            </div>
                          ) : isHoliday ? (
                            <div
                              className={`text-[10px] ${holidayColor?.text} flex items-center gap-0.5 mt-0.5 font-bold truncate`}
                            >
                              Holiday
                            </div>
                          ) : isMultiDayStart ? (
                            <div className="text-[10px] text-info flex items-center gap-0.5 mt-0.5 font-bold truncate">
                              Starts
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
                {upcomingEvents.length === 0 && !loading && (
                  <p className="text-sm text-muted-foreground italic">
                    No upcoming events scheduled.
                  </p>
                )}
                </div>
              )}
            </Card>

          </motion.div>

          {/* Right: Selected Date Details */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.4 }}
          >

            <Card className="rounded-3xl shadow-xl border-border bg-card/80 backdrop-blur-xl max-w-full overflow-hidden p-0 gap-0">
              <button 
                onClick={() => setShowDetails(!showDetails)}
                className="w-full text-left py-2 px-4 border-b border-border bg-muted/50 rounded-t-3xl flex items-center justify-between cursor-pointer hover:bg-muted transition-colors"
              >
                <div>
                  <h2 className="text-sm font-bold text-foreground leading-tight">
                    {selectedDateStr
                      ? formatDate(selectedDateStr, { weekday: "long", month: "long" })
                      : "Select a date"}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {selectedEvents.length} event
                    {selectedEvents.length !== 1 ? "s" : ""} scheduled
                  </p>
                </div>
                {showDetails ? <ChevronUp className="w-5 h-5 text-muted-foreground" /> : <ChevronDown className="w-5 h-5 text-muted-foreground" />}
              </button>

              {showDetails && (
                <div className="p-3 md:p-4">
                {selectedEvents.length > 0 ? (
                  <div className="space-y-3">
                    {selectedEvents.map((event, idx) => {
                      const isHoliday = event.type === "holiday";
                      const holidayColor = isHoliday
                        ? getHolidayColor(event.title)
                        : null;
                      return (
                        <div
                          key={idx}
                          className={`p-3 md:p-4 rounded-xl bg-card border border-border-strong shadow-sm relative overflow-hidden group ${isHoliday ? "opacity-80" : ""}`}
                        >
                          <div
                            className={`absolute left-0 top-0 bottom-0 w-1 ${isHoliday ? holidayColor?.solid : "bg-primary"}`}
                          />
                          <div className="flex items-center gap-2 mb-2 flex-wrap">
                            <h3 className="text-base font-bold text-foreground">
                              {event.title}
                            </h3>
                            {isHoliday && (
                              <span
                                className={`px-2 py-0.5 rounded-full ${holidayColor?.badge} text-xs font-bold uppercase`}
                              >
                                Holiday
                              </span>
                            )}
                            {event.endDate &&
                              event.date === selectedDateStr &&
                              !isHoliday && (
                                <span className="px-2 py-0.5 rounded-full bg-info/10 text-info text-xs font-bold uppercase">
                                  Tournament Starts
                                </span>
                              )}
                            {event.endDate &&
                              event.endDate === selectedDateStr &&
                              !isHoliday && (
                                <span className="px-2 py-0.5 rounded-full bg-secondary/10 text-secondary text-xs font-bold uppercase">
                                  Final Day
                                </span>
                              )}
                          </div>

                          {/* Date range */}
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-soft mb-2">
                            <CalendarDays className="w-3.5 h-3.5 text-info" />
                            {event.endDate && event.endDate !== event.date
                              ? formatDateRange(event.date, event.endDate)
                              : formatDate(event.date, { year: "auto" }) || event.date}
                          </div>

                          <div className="flex flex-wrap gap-3 mb-3">
                            {event.time && (
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-soft">
                                <Clock className="w-3.5 h-3.5 text-primary" />{" "}
                                {event.time}
                              </div>
                            )}
                            {event.location && (
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-soft">
                                <MapPin className="w-3.5 h-3.5 text-primary" />{" "}
                                {event.location}
                              </div>
                            )}
                          </div>

                          {event.registrationDeadline && (
                            <div className="mb-4 inline-block px-3 py-1 bg-warning/10 border border-warning/40 rounded-md text-warning text-xs font-bold">
                              Registration Deadline:{" "}
                              {formatDate(event.registrationDeadline) || event.registrationDeadline}
                            </div>
                          )}

                          {event.link && (
                            <a href={event.link}>
                              <button className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary/80 transition group-hover:underline">
                                View Event Details{" "}
                                <ArrowRight className="w-4 h-4" />
                              </button>
                            </a>
                          )}
                          {event.url && (
                            <a
                              href={event.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-2 text-sm font-bold text-primary hover:text-primary/80 transition group-hover:underline mt-2"
                            >
                              External Link{" "}
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {selectedEvents.length === 0 && (!tournamentData || !dateFilterHasMatches(tournamentData, selectedDateStr)) && (
                  <div className="flex items-center gap-3 py-3 px-4 justify-center md:justify-start bg-muted/30 rounded-xl">
                    <CalendarDays className="w-5 h-5 text-muted-foreground shrink-0" />
                    <div className="text-left">
                      <h3 className="text-xs font-bold text-muted-foreground leading-none">
                        No Events Scheduled
                      </h3>
                      <p className="text-[10px] text-muted-foreground mt-1 leading-tight">
                        Enjoy the rest of your day!
                      </p>
                    </div>
                  </div>
                )}
                </div>
              )}
            </Card>

            {tournamentData && selectedDateStr && dateFilterHasMatches(tournamentData, selectedDateStr) && (
              <Card className="rounded-3xl shadow-xl border-border bg-card/80 backdrop-blur-xl mt-6 overflow-hidden max-w-full p-0 gap-0">
                <div className="bg-muted/50 p-5 md:p-6 border-b border-border">
                  <h3 className="text-xl font-black text-foreground flex items-center gap-2">
                    <Trophy className="w-5 h-5 text-primary" />
                    Tournament Matches
                  </h3>
                </div>
                <ScheduleView tournamentData={tournamentData} dateFilter={selectedDateStr} />
              </Card>
            )}
          </motion.div>
        </div>
      </div>
    </div>
    </section>
  );
}
