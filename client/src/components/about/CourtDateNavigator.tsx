import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { QuickDay } from "./courtSchedule.compute";

interface CourtDateNavigatorProps {
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  todayStr: string;
  quickDays: QuickDay[];
  dateStripRef: React.RefObject<HTMLDivElement>;
  handleJumpToToday: () => void;
  scrollDateStrip: (direction: "left" | "right", isModal?: boolean) => void;
  scrollToDate: (dateStr: string, smooth?: boolean) => void;
}

/** Date navigator bar: Today jump, scrollable date strip and the date picker. */
export function CourtDateNavigator({
  selectedDate,
  setSelectedDate,
  todayStr,
  quickDays,
  dateStripRef,
  handleJumpToToday,
  scrollDateStrip,
  scrollToDate,
}: CourtDateNavigatorProps) {
  return (
    <div className="my-4 sm:my-5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3">
      {/* Infinite Scrollable Date Strip with Today Jump Button and Left / Right Arrows */}
      <div className="flex items-center gap-1.5 w-full md:max-w-[70%] lg:max-w-[74%] min-w-0">
        {/* Jump to Today Button */}
        <button
          type="button"
          onClick={handleJumpToToday}
          className={cn(
            "px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1 flex-shrink-0 border shadow-sm",
            selectedDate === todayStr
              ? "bg-success/25 text-success border-success/40"
              : "bg-muted/90 hover:bg-muted-strong text-soft hover:text-foreground border-border-strong/60"
          )}
          title="Jump to Today's date"
        >
          <span>Today</span>
        </button>

        <button
          type="button"
          onClick={() => scrollDateStrip("left")}
          className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-muted/90 hover:bg-muted-strong text-soft hover:text-foreground border border-border-strong/60 flex items-center justify-center flex-shrink-0 transition-colors shadow-sm"
          title="Scroll earlier dates"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div
          ref={dateStripRef}
          className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1.5 sm:pb-0 scrollbar-none flex-1 min-w-0"
        >
          {quickDays.map((q) => {
            const isSelected = selectedDate === q.dateStr;
            return (
              <button
                key={q.dateStr}
                data-date={q.dateStr}
                onClick={() => {
                  setSelectedDate(q.dateStr);
                  scrollToDate(q.dateStr, true);
                }}
                className={cn(
                  "w-[104px] sm:w-[114px] min-w-[104px] sm:min-w-[114px] py-1.5 sm:py-2 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 flex-shrink-0 font-bold",
                  isSelected
                    ? "bg-success text-success-foreground font-black shadow-md shadow-success/25 scale-[1.02]"
                    : "bg-muted/90 hover:bg-muted-strong text-soft border border-border-strong/60"
                )}
              >
                <span className="truncate">{q.dayName}</span>
                <span
                  className={cn(
                    "text-[10px] sm:text-[11px] font-semibold whitespace-nowrap",
                    "text-current opacity-80"
                  )}
                >
                  {q.formattedDate}
                </span>
                {q.isHoliday ? (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-danger animate-pulse flex-shrink-0"
                    title={`Gymkhana Holiday: ${q.holidayName || ""}`}
                  />
                ) : q.bookingCount > 0 ? (
                  <span
                    className={cn(
                      "w-1.5 h-1.5 rounded-full flex-shrink-0",
                      isSelected
                        ? "bg-danger/20 ring-2 ring-danger/40"
                        : "bg-danger animate-pulse"
                    )}
                    title={`${q.bookingCount} event reservation(s) on this date`}
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => scrollDateStrip("right")}
          className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-muted/90 hover:bg-muted-strong text-soft hover:text-foreground border border-border-strong/60 flex items-center justify-center flex-shrink-0 transition-colors shadow-sm"
          title="Scroll later dates"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Custom Date Input with Visible Calendar Icon at the Rightmost */}
      <div className="flex items-center justify-end w-full sm:w-auto">
        <div className="relative flex items-center w-full sm:w-auto">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) setSelectedDate(e.target.value);
            }}
            style={{ colorScheme: "dark" }}
            className="custom-picker-input w-full sm:w-[150px] pl-3.5 pr-10 py-1.5 rounded-xl text-xs font-bold border border-border-strong bg-background text-foreground cursor-pointer focus:outline-none focus:ring-1 focus:ring-success [color-scheme:dark]"
          />
          <Calendar className="w-4 h-4 text-success absolute right-3 pointer-events-none" />
        </div>
      </div>
    </div>
  );
}
