import type { TournamentReadiness } from "@/hooks/queries/useCheckins";
import { supabase } from "@/lib/supabase";
import {
  Settings2,
  Play,
  CalendarDays,
  Flag,
  Eye,
  ClipboardEdit,
  Megaphone,
} from "lucide-react";
import { toast } from "sonner";
import { getCourtColor, cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/dates";
import {
  invokeCallToCourt,
  fetchTournamentRowOrNull,
} from "@/services/tournamentService";
import { teamService } from "@/services/teamService";
import {
  CallMissingButton,
  UmpireWhosHere,
  startWarning,
} from "@/components/checkin/OfficialBoard";
import { friendlySlotLabel } from "@/lib/slotLabel";
import type { TournamentMatchForUmpire } from "./types";

/** Step 3 match card: players, scoring rules, check-in and the official's actions. */
export function MatchDetailsCard({
  colors,
  selectedMatch,
  checkinTid,
  readiness,
  readinessMatch,
  onStartMatch,
  setActiveTieForConsole,
  setWalkoverFor,
  openDirectScore,
  openReschedule,
}: {
  colors: { bg: string; active: string; dot: string };
  selectedMatch: TournamentMatchForUmpire;
  checkinTid: string | null;
  readiness: TournamentReadiness;
  readinessMatch: (id: string | undefined) => TournamentReadiness["matches"][number] | null;
  onStartMatch: (match: TournamentMatchForUmpire) => void;
  setActiveTieForConsole: React.Dispatch<React.SetStateAction<{ tie: any; tournament: any } | null>>;
  setWalkoverFor: React.Dispatch<React.SetStateAction<TournamentMatchForUmpire | null>>;
  openDirectScore: (m: TournamentMatchForUmpire) => void;
  openReschedule: (m: TournamentMatchForUmpire) => void;
}) {
  return (
    <div className="bg-muted rounded-xl border border-border-strong overflow-hidden">
      {/* Category + round banner */}
      <div className={`px-3 py-2 flex items-center gap-2 text-xs ${colors.active}`}>
        <span className="font-black">{selectedMatch.category}</span>
        <span className="font-bold opacity-80">·</span>
        <span className="font-bold opacity-90">{selectedMatch.round_name}</span>
        <span className="ml-auto text-[10px] font-black opacity-70 tracking-wider">{selectedMatch.match_code}</span>
      </div>

      <div className="p-3 space-y-2.5">
        {/* Players — inline row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-[10px] text-muted-foreground font-bold uppercase">Team 1</p>
            <p className="text-foreground font-black text-xs truncate">{friendlySlotLabel(selectedMatch.team1_label ?? "TBD")}</p>
          </div>
          <span className="text-[10px] font-black text-danger bg-card px-2 py-0.5 rounded-full shrink-0">VS</span>
          <div className="flex-1 min-w-0 text-right">
            <p className="text-[10px] text-muted-foreground font-bold uppercase">Team 2</p>
            <p className="text-foreground font-black text-xs truncate">{friendlySlotLabel(selectedMatch.team2_label ?? "TBD")}</p>
          </div>
        </div>

        {/* Scoring config + court/time — single compact row */}
        <div className="bg-card rounded-lg px-2.5 py-1.5 flex items-center gap-2 flex-wrap text-[10px] text-muted-foreground">
          <Settings2 className="w-3 h-3 text-primary shrink-0" />
          <span><span className="font-bold text-primary">{selectedMatch.points_to_win}</span>pts</span>
          <span>·</span>
          <span>Bo<span className="font-bold text-foreground">{selectedMatch.best_of_sets}</span></span>
          <span>·</span>
          <span>GP@<span className="font-bold text-foreground">{selectedMatch.golden_point}</span></span>
          {selectedMatch.court_number && (
            <>
              <span>·</span>
              <span className={cn("font-bold", getCourtColor(selectedMatch.court_number))}>C{selectedMatch.court_number}</span>
            </>
          )}
          {selectedMatch.scheduled_at && (
            <>
              <span>·</span>
              <span>{formatDateTime(selectedMatch.scheduled_at, { year: "auto" })}</span>
            </>
          )}
        </div>

        {/* Who's here, with "Check in for them" */}
        {checkinTid && readinessMatch(selectedMatch.id) && (
          <UmpireWhosHere data={readiness} match={readinessMatch(selectedMatch.id)!} tournamentId={checkinTid} />
        )}

        {/* Start button */}
        <button
          onClick={async () => {
            const sessionResponse = await supabase.auth.getSession();
            if (!sessionResponse.data.session?.user?.id) {
              toast.error("Session expired. Please sign in again.");
              return;
            }
            onStartMatch(selectedMatch);
          }}
          className="w-full py-3 rounded-xl bg-primary hover:bg-primary text-primary-foreground font-black text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-primary/30"
        >
          <Play className="w-4 h-4 fill-foreground" />
          {selectedMatch.status === "in_progress" ? "Resume Match" : "Start Umpiring"}
        </button>
        {readinessMatch(selectedMatch.id) && startWarning(readiness, readinessMatch(selectedMatch.id)!) && (
          <p className="text-center text-[11px] text-warning">{startWarning(readiness, readinessMatch(selectedMatch.id)!)}</p>
        )}
        {checkinTid && readinessMatch(selectedMatch.id) && selectedMatch.status !== "in_progress" && (
          <CallMissingButton data={readiness} match={readinessMatch(selectedMatch.id)!} tournamentId={checkinTid} />
        )}

        {/* Call players to the court (push to both sides) */}
        {selectedMatch.status !== "in_progress" && (
          <button
            onClick={async () => {
              try {
                const data = await invokeCallToCourt({ match_id: selectedMatch.id });
                toast.success(`Called ${(data as any)?.notified ?? 0} player(s) to court`);
              } catch (error: any) {
                let detail = "";
                try {
                  detail = (await error?.context?.json?.())?.error ?? "";
                } catch { /* ignore */ }
                toast.error(detail || error?.message || "Couldn't call the players");
              }
            }}
            className="w-full py-2 rounded-lg border border-success/40 bg-success/10 text-success font-bold text-[10px] uppercase tracking-wider transition hover:bg-success/20 flex items-center justify-center gap-1.5"
          >
            <Megaphone className="w-3.5 h-3.5" /> Call players to court
          </button>
        )}

        {/* Team Tie Lineup & Reveal Console */}
        {selectedMatch.tie_id && (
          <button
            onClick={async () => {
              const tieData = await teamService.getTieWithTeamNames(selectedMatch.tie_id);
              const tourData = await fetchTournamentRowOrNull(selectedMatch.tournament_id);
              if (tieData) {
                setActiveTieForConsole({ tie: tieData, tournament: tourData });
              }
            }}
            className="w-full py-2 rounded-lg border border-primary/40 bg-primary/10 text-primary font-bold text-[10px] uppercase tracking-wider transition hover:bg-primary/20 flex items-center justify-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" /> Lineup & Reveal Console
          </button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setWalkoverFor(selectedMatch)}
            className="py-2 rounded-lg border border-warning/50 text-warning font-bold text-[10px] uppercase tracking-wider transition hover:bg-[color-mix(in_srgb,var(--warning)_12%,transparent)] flex items-center justify-center gap-1.5">
            <Flag className="w-3.5 h-3.5" /> Walkover
          </button>

          {selectedMatch.status !== "in_progress" ? (
            <>
              <button
                onClick={() => openDirectScore(selectedMatch)}
                className="py-2 rounded-lg border border-success/40 text-success font-bold text-[10px] uppercase tracking-wider transition hover:bg-success/10 flex items-center justify-center gap-1.5">
                <ClipboardEdit className="w-3.5 h-3.5" /> Enter Score
              </button>
              <button
                onClick={() => openReschedule(selectedMatch)}
                className="col-span-2 py-2 rounded-lg border border-border-strong text-soft font-bold text-[10px] uppercase tracking-wider transition hover:border-info hover:text-info flex items-center justify-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5" /> Reschedule
              </button>
            </>
          ) : (
            <div />
          )}
        </div>
      </div>
    </div>
  );
}
