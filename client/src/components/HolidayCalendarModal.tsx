import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { fetchSiteDataEntry } from "@/services/playerService";
import { daysInMonth, formatDate, formatMonthYear, istDayKey, istParts, istWeekday, todayIST } from "@/lib/dates";

interface Holiday {
  date: string;
  name: string;
}

export function HolidayCalendarModal({ onClose }: { onClose: () => void }) {
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  // The month shown, as IST calendar numbers (month 1–12).
  const [view, setView] = useState(() => {
    const { year, month } = istParts(new Date())!;
    return { year, month };
  });

  useEffect(() => {
    fetchSiteDataEntry("holidays")
      .then(({ data }) => {
        if (data?.value) {
          const val = data.value as any;
          setHolidays(Array.isArray(val) ? val : (val.holidays || []));
        }
        setLoading(false);
      });
  }, []);

  const { year, month } = view;
  const monthKey = (d: number) => `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const firstDay = istWeekday(monthKey(1)) ?? 0;
  const monthDays = daysInMonth(year, month);
  const today = todayIST();
  const shiftMonth = (delta: number) =>
    setView(({ year: y, month: m }) => {
      const index = y * 12 + (m - 1) + delta;
      return { year: Math.floor(index / 12), month: (index % 12) + 1 };
    });

  const holidayMap: Record<string, string> = {};
  holidays.forEach(h => { if (h.date) holidayMap[h.date] = h.name; });

  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: monthDays }, (_, i) => i + 1),
  ];

  const monthStr = formatMonthYear(monthKey(1));
  const upcomingHolidays = holidays
    .filter(h => h.date && (istDayKey(h.date) ?? "") >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-media/70 backdrop-blur-sm p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        transition={{ duration: 0.2 }}
        className="bg-card border border-border-strong rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-info/30 to-individual/30 border-b border-border-strong p-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-info" />
            <h3 className="font-black text-foreground text-base">Holiday Calendar</h3>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-xl hover:bg-foreground/10 text-muted-foreground hover:text-foreground transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4">
          {/* Month navigation */}
          <div className="flex items-center justify-between mb-3">
            <button
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-sm font-black text-foreground">{monthStr}</span>
            <button
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Day headers */}
          <div className="grid grid-cols-7 mb-1">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(d => (
              <div key={d} className="text-center text-[10px] font-black text-muted-foreground py-1">{d}</div>
            ))}
          </div>

          {/* Calendar grid */}
          {loading ? (
            <div className="h-32 flex items-center justify-center">
              <div className="w-6 h-6 border-2 border-info border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((day, idx) => {
                if (!day) return <div key={idx} />;
                const dateStr = monthKey(day);
                const holidayName = holidayMap[dateStr];
                const isToday = dateStr === today;
                const isSunday = (firstDay + day - 1) % 7 === 0;
                return (
                  <div
                    key={idx}
                    title={holidayName}
                    className={`relative flex items-center justify-center h-8 rounded-lg text-xs font-bold transition-all ${
                      isToday ? "bg-primary text-primary-foreground" :
                      holidayName ? "bg-danger/25 text-danger ring-1 ring-danger/40" :
                      isSunday ? "text-danger" : "text-soft hover:bg-muted"
                    }`}
                  >
                    {day}
                    {holidayName && !isToday && (
                      <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-danger" />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Upcoming holidays list */}
          {upcomingHolidays.length > 0 && (
            <div className="mt-4 space-y-1.5">
              <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-2">Upcoming Holidays</p>
              {upcomingHolidays.map((h, i) => (
                <div key={i} className="flex items-center gap-2 p-2 bg-muted/60 rounded-xl">
                  <div className="w-1.5 h-1.5 rounded-full bg-danger shrink-0" />
                  <span className="text-xs font-bold text-soft flex-1">{h.name}</span>
                  <span className="text-[10px] font-black text-muted-foreground">
                    {formatDate(h.date, { year: "never" })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
