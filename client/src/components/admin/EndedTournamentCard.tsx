import { useQueryClient } from "@tanstack/react-query";
import { Check, Flag, Loader2, Settings2 } from "lucide-react";
import { formatDate } from "@/lib/dates";
import type { Tournament } from "@/types/tournament";
import { ENDED_LIVE_TOURNAMENTS_KEY } from "./endedTournaments";
import { useTournamentStatusTransition } from "./useTournamentStatusTransition";

/**
 * Admin Home → Needs attention: a tournament still live after its end date.
 * "Mark finished" uses the same status change as the tournament's Setup tab.
 */
export function EndedTournamentCard({
  tournament,
  onOpenSettings,
}: {
  tournament: Tournament;
  onOpenSettings: (tournamentId: string) => void;
}) {
  const qc = useQueryClient();
  const { transition, transitioning } = useTournamentStatusTransition();
  const ended = formatDate(tournament.end_date);

  const markFinished = async () => {
    const done = await transition(tournament, "completed", {
      title: "Mark tournament finished?",
      description: `"${tournament.name}" ended on ${ended}. It moves to Completed and shows under Results.`,
      confirmLabel: "Mark finished",
    });
    if (!done) return;
    void qc.invalidateQueries({ queryKey: ENDED_LIVE_TOURNAMENTS_KEY });
    void qc.invalidateQueries({ queryKey: ["tournaments"] });
  };

  return (
    <div className="h-full rounded-2xl border border-warning/50 bg-card p-4">
      <p className="flex items-start gap-2">
        <Flag className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-bold">{tournament.name}: ended on {ended}, still live</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">Mark it finished so it moves to Results.</span>
        </span>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void markFinished()}
          disabled={transitioning}
          aria-label={`Mark ${tournament.name} finished`}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-black text-primary-foreground transition disabled:opacity-50"
        >
          {transitioning ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
          Mark finished
        </button>
        <button
          type="button"
          onClick={() => onOpenSettings(tournament.id)}
          aria-label={`Open ${tournament.name} settings`}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-bold text-soft transition hover:bg-muted"
        >
          <Settings2 className="h-4 w-4" aria-hidden /> Open settings
        </button>
      </div>
    </div>
  );
}
