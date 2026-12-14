import { CalendarX } from "lucide-react";
import type { BookingDisplayItem, Holiday } from "./courtSchedule.types";
import { formatTime12h } from "./courtSchedule.utils";

interface CourtDayTimelineProps {
  currentHoliday: Holiday | null;
  getCourtBookings: (courtNum: number) => BookingDisplayItem[];
  setSelectedCourtDetails: (courtNum: number | null) => void;
}

/** The selected day: holiday notice, or the 3 court timeline bars (6:00 AM to 10:20 PM). */
export function CourtDayTimeline({ currentHoliday, getCourtBookings, setSelectedCourtDetails }: CourtDayTimelineProps) {
  return currentHoliday ? (
    <div className="p-4 sm:p-6 rounded-2xl bg-danger/10 border border-danger/35 text-center sm:text-left flex flex-col sm:flex-row items-center gap-3.5 my-4">
      <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-danger/20 text-danger border border-danger/40 flex items-center justify-center flex-shrink-0">
        <CalendarX className="w-5 h-5 sm:w-6 sm:h-6" />
      </div>
      <div>
        <div className="flex items-center gap-2 justify-center sm:justify-start">
          <span className="text-[10px] sm:text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-danger text-danger-foreground">
            Closed
          </span>
          <h3 className="font-black text-sm sm:text-base text-danger">
            {currentHoliday.name} — Facility Closed All Day
          </h3>
        </div>
        <p className="text-xs text-danger/80 mt-1">
          All 3 courts are closed as per official Gymkhana holidays. Tournament matches and play for users are not permitted on this day.
        </p>
      </div>
    </div>
  ) : (
    /* ── VISUAL TIMELINE BAR (6:00 AM to 10:20 PM) ── */
    <div className="space-y-3 sm:space-y-4 my-2">
      {/* Time Axis Header (Desktop) */}
      <div className="hidden sm:grid grid-cols-[56px_1fr] gap-3 items-center text-[10px] font-bold text-muted-foreground uppercase tracking-wider px-1">
        <span className="text-center">Court</span>
        <div className="relative w-full h-5">
          <span className="absolute left-0">6 AM</span>
          <span className="absolute left-[18.4%] -translate-x-1/2">9 AM</span>
          <span className="absolute left-[42.9%] -translate-x-1/2">1 PM</span>
          <span className="absolute left-[67.3%] -translate-x-1/2">5 PM</span>
          <span className="absolute right-0">10:20 PM</span>
        </div>
      </div>

      {/* 3 Courts Timeline Bars */}
      <div className="space-y-2.5 sm:space-y-3">
        {[1, 2, 3].map((courtNum) => {
          const bookedBlocks = getCourtBookings(courtNum);

          return (
            <div
              key={courtNum}
              onClick={() => setSelectedCourtDetails(courtNum)}
              className="p-2.5 sm:p-3.5 rounded-2xl bg-background/70 border border-border flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 hover:border-success/50 cursor-pointer transition-all group"
            >
              {/* Court Badge & Operating Hours */}
              <div className="flex sm:flex-col items-center justify-between sm:justify-center sm:w-12 flex-shrink-0">
                <span className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-muted border border-border-strong/80 text-success font-black text-xs sm:text-sm flex items-center justify-center shadow-inner group-hover:scale-105 transition-transform">
                  C{courtNum}
                </span>
                <span className="hidden sm:block text-[10px] text-muted-foreground font-semibold mt-1 tracking-tight">
                  Mat {courtNum}
                </span>
                <span className="sm:hidden text-[10px] text-muted-foreground font-bold tracking-wider">
                  6 AM – 10:20 PM
                </span>
              </div>

              {/* Solid Timeline Bar - Fixed rock-solid height on small screens, expands on desktop */}
              <div className="relative w-full sm:flex-1 h-8 sm:h-9 min-h-[32px] sm:min-h-[36px] rounded-xl overflow-hidden bg-success border border-success/40 shadow-inner flex items-center">
                {/* Faint dashed vertical time guidelines across bar: 9 AM (18.4%), 1 PM (42.9%), 5 PM (67.3%) */}
                <div className="absolute inset-0 pointer-events-none z-10">
                  <div className="absolute top-0 bottom-0 left-[18.4%] border-l border-success/40 border-dashed" />
                  <div className="absolute top-0 bottom-0 left-[42.9%] border-l border-success/40 border-dashed" />
                  <div className="absolute top-0 bottom-0 left-[67.3%] border-l border-success/40 border-dashed" />
                </div>

                {/* Red Booked Blocks */}
                {bookedBlocks.map((b) => (
                  <div
                    key={b.id}
                    style={{
                      left: `${b.leftPercent}%`,
                      width: `${Math.max(b.widthPercent, 6)}%`,
                    }}
                    className="absolute top-0 bottom-0 bg-danger hover:bg-danger/90 transition-colors z-20 flex items-center justify-center px-1 text-[10px] sm:text-[10px] font-black text-danger-foreground truncate shadow-md border-x border-danger/50"
                    title={`${b.title} (${formatTime12h(b.startTimeStr)}–${formatTime12h(b.endTimeStr)})`}
                  >
                    <span className="truncate">{b.title}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Helpful click guidance note - Optimized for small screens */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 text-[11px] text-muted-foreground px-1 pt-1">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-soft">
            <span className="w-2.5 h-2.5 rounded bg-success border border-success/40" />
            <span>Open to play</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-soft">
            <span className="w-2.5 h-2.5 rounded bg-danger border border-danger/40" />
            <span>Booked</span>
          </span>
        </div>
        <span className="text-[10px] sm:text-[11px] text-muted-foreground hover:text-success transition-colors">
          Click any court bar for full details
        </span>
      </div>
    </div>
  );
}
