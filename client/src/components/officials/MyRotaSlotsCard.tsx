import { CalendarClock, ListFilter } from "lucide-react";
import { rotaCourtLabel, slotState, slotTimeLabel } from "@/lib/umpireRota";
import { courtKey } from "@/lib/matchView";
import type { MyRotaSlot } from "@/services/tournament/rota";

/**
 * Umpire screen: "Your slots", the signed-in official's running and upcoming
 * rota slots. A running slot with a court offers its court's match list.
 */
export function MyRotaSlotsCard({
  slots,
  now,
  onShowCourt,
  showTournament = true,
}: {
  /** Already limited to this official's running and upcoming slots. */
  slots: MyRotaSlot[];
  now: Date;
  /** Filter the match list to this slot's court. */
  onShowCourt?: (slot: MyRotaSlot) => void;
  /** Show the tournament's name on each slot (off on a tournament's own page). */
  showTournament?: boolean;
}) {
  if (slots.length === 0) return null;
  const shown = slots.slice(0, 5);

  return (
    <section aria-labelledby="my-rota-title" className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex items-center gap-2">
        <CalendarClock className="w-4 h-4 text-primary shrink-0" aria-hidden />
        <h3 id="my-rota-title" className="text-sm font-black text-foreground">Your slots</h3>
        <span className="text-[11px] font-bold text-muted-foreground">({slots.length})</span>
      </div>
      <ul className="mt-3 space-y-2">
        {shown.map((slot) => {
          const running = slotState(slot, now) === "running";
          const court = rotaCourtLabel(slot.court);
          return (
            <li
              key={slot.id}
              className={`rounded-xl border p-3 ${running ? "border-success/50 bg-success/10" : "border-border bg-background/40"}`}
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-black text-foreground">
                    {court}
                    {running && (
                      <span className="rounded-md bg-success/20 px-1.5 py-0.5 text-[10px] font-black uppercase text-success">Now</span>
                    )}
                  </p>
                  <p className="text-xs font-bold text-muted-foreground">{slotTimeLabel(slot, now)}</p>
                  {showTournament && slot.tournament_name && (
                    <p className="truncate text-[11px] text-muted-foreground">{slot.tournament_name}</p>
                  )}
                  {slot.note && <p className="mt-0.5 text-xs text-foreground break-words">{slot.note}</p>}
                </div>
              </div>
              {running && onShowCourt && courtKey(slot.court) && (
                <button
                  type="button"
                  onClick={() => onShowCourt(slot)}
                  className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-success px-3 text-sm font-black text-on-accent hover:bg-success/90 transition sm:w-auto"
                >
                  <ListFilter className="w-4 h-4" aria-hidden /> Show {court} matches
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {slots.length > shown.length && (
        <p className="mt-2 text-[11px] text-muted-foreground">+{slots.length - shown.length} more later</p>
      )}
    </section>
  );
}
