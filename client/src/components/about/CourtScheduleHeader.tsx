import { CalendarDays, ShieldCheck, Plus, CalendarRange } from "lucide-react";

interface CourtScheduleHeaderProps {
  isAuthorizedAdmin: boolean;
  handleOpenAddBooking: (courtPreset?: number) => void;
  setShowTimelineModal: (open: boolean) => void;
  setShowRulesModal: (open: boolean) => void;
}

/** Title row with the admin Booking button and the Timeline / Rules buttons. */
export function CourtScheduleHeader({
  isAuthorizedAdmin,
  handleOpenAddBooking,
  setShowTimelineModal,
  setShowRulesModal,
}: CourtScheduleHeaderProps) {
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 pb-4 sm:pb-5 border-b border-border">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-success/15 border border-success/25 text-success flex items-center justify-center flex-shrink-0 shadow-inner">
          <CalendarDays className="w-5 h-5 sm:w-6 sm:h-6" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-2xl font-black text-foreground tracking-tight">
              Court Availability & Schedule
            </h2>
          </div>
          <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5">
            Operating Hours: 6:00 AM – 10:20 PM
          </p>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full md:w-auto">
        {isAuthorizedAdmin && (
          <button
            onClick={() => handleOpenAddBooking()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-success hover:bg-success/90 text-success-foreground transition-all shadow-md shadow-success/20 whitespace-nowrap flex-shrink-0"
          >
            <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span>Booking</span>
          </button>
        )}

        <button
          onClick={() => setShowTimelineModal(true)}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-muted hover:bg-muted-strong text-foreground border border-border-strong transition-all hover:border-team/50 shadow-sm"
        >
          <CalendarRange className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-team" />
          <span>Timeline</span>
        </button>

        <button
          onClick={() => setShowRulesModal(true)}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-muted hover:bg-muted-strong text-foreground border border-border-strong transition-all hover:border-success/50 shadow-sm"
        >
          <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-success" />
          <span>Rules</span>
        </button>
      </div>
    </div>
  );
}
