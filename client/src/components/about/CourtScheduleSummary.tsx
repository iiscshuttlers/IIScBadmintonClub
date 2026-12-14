import { cn } from "@/lib/utils";
import type { ScheduleSummary } from "./courtSchedule.compute";

interface CourtScheduleSummaryProps {
  scheduleSummary: ScheduleSummary;
}

/** Dynamic status summary in the schedule card's footer. */
export function CourtScheduleSummary({ scheduleSummary }: CourtScheduleSummaryProps) {
  return (
    <div className="mt-3.5 sm:mt-4 p-3.5 sm:p-4 rounded-2xl bg-background border border-border flex items-start gap-2.5 sm:gap-3 shadow-inner">
      <div
        className={cn(
          "w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full mt-1 flex-shrink-0 animate-pulse",
          scheduleSummary.isHoliday
            ? "bg-danger"
            : scheduleSummary.allOpen
            ? "bg-success"
            : "bg-warning"
        )}
      />
      <div className="flex-1">
        <p className="text-xs sm:text-sm font-bold text-foreground leading-snug">
          {scheduleSummary.text}
        </p>
        {scheduleSummary.subtext && (
          <p className="text-[11px] sm:text-xs text-muted-foreground mt-1 font-medium">
            {scheduleSummary.subtext}
          </p>
        )}
      </div>
    </div>
  );
}
