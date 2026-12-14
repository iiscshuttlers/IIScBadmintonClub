import type { ConfirmActionState, UmpireScoringScreenProps } from "./types";
import {
  Save,
  Tv2,
} from "lucide-react";
import { toast } from "sonner";
import { umpireService } from "@/services/umpireService";

/** Point-by-point log, newest first. */
export function PointLog({ match }: Pick<UmpireScoringScreenProps, "match">) {
  return (
    <div className="mt-4 bg-muted/60 border border-border-strong rounded-2xl overflow-hidden max-h-64 overflow-y-auto">
      <div className="px-4 py-2.5 border-b border-border-strong flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-xs font-black text-muted-foreground uppercase tracking-wider">Match Log</span>
          <div className="flex items-center gap-3 mt-1 text-[10px]">
            <span className="text-primary font-bold">T1: {match.t1.p1Name}{match.t1.p2Name && ` / ${match.t1.p2Name}`}</span>
            <span className="text-info font-bold">T2: {match.t2.p1Name}{match.t2.p2Name && ` / ${match.t2.p2Name}`}</span>
          </div>
        </div>
        <span className="text-xs text-muted-foreground">{match.pointLog.length} events</span>
      </div>
      {match.pointLog.length === 0 ? (
        <div className="px-4 py-6 text-center text-muted-foreground text-sm">No points logged yet</div>
      ) : (
        <div className="divide-y divide-border-strong/50">
          {[...match.pointLog].reverse().map((entry, i) => (
            <div key={i} className="px-4 py-2 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <span className={`font-black ${
                  entry.team === 1 ? "text-primary"
                  : entry.team === 2 ? "text-info"
                  : entry.team === "let" ? "text-info"
                  : "text-secondary"
                }`}>
                  {entry.team === 1 ? "T1 +" : entry.team === 2 ? "T2 +" : entry.team === "let" ? "LET" : "FAULT"}
                </span>
                {entry.note && <span className="text-muted-foreground">{entry.note}</span>}
                <span className="text-muted-foreground">G{entry.gameNum}</span>
              </div>
              <div className="font-mono font-bold text-soft shrink-0">
                {entry.t1Score} — {entry.t2Score}
                <span className={`ml-1.5 text-[10px] ${entry.serverTeam === 1 ? "text-primary" : "text-info"}`}>
                  🏸T{entry.serverTeam}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Bottom dock while playing: push the score to devices, or finish the match. */
export function MatchActionDock({
  match,
  tournamentMatch,
  updateMatch,
  setConfirmAction,
  practice = false,
}: Pick<UmpireScoringScreenProps, "match" | "tournamentMatch" | "updateMatch" | "practice"> & {
  setConfirmAction: React.Dispatch<React.SetStateAction<ConfirmActionState | null>>;
}) {
  return (
    <div className="mt-5 mb-1 p-1.5 rounded-2xl bg-foreground/[0.03] border border-foreground/[0.06] backdrop-blur-sm">
      <div className={`grid ${practice ? "grid-cols-1" : "grid-cols-2"} gap-1.5`}>
        {/* Push Score sends to every member's phone: never in practice. */}
        {!practice && (
        <button
          onClick={async () => {
            const t1Name = match.t1.p2Name ? `${match.t1.p1Name} & ${match.t1.p2Name}` : match.t1.p1Name;
            const t2Name = match.t2.p2Name ? `${match.t2.p1Name} & ${match.t2.p2Name}` : match.t2.p1Name;
            const setsHistory = match.setsHistory.length > 0 ? match.setsHistory.join(", ") : "Set 1";
            const scoreMessage = `${t1Name} vs ${t2Name} | Sets: ${setsHistory} | Game: ${match.t1.score}-${match.t2.score}`;
            try {
              await umpireService.pushMatchAlert({
                court: tournamentMatch?.court_number ? `Court ${tournamentMatch.court_number}` : "Main Court",
                message: scoreMessage,
                tournamentId: tournamentMatch?.tournament_id,
              });
            } catch (e) {
              console.warn("Match alert warning", e);
            }
            let pushResp: any = null;
            let pushErr: any = null;
            try {
              // The function builds the push text from this match's live score.
              pushResp = await umpireService.invokePushLiveScore({ match_id: match.id });
            } catch (err: any) {
              pushErr = err;
            }
            if (pushErr) {
              toast.warning("Live banner shown, but device push failed: " + pushErr.message);
            } else if (pushResp?.cooldown) {
              toast.info("Live banner shown. The score was pushed to devices less than 2 minutes ago.");
            } else if (pushResp?.total === 0) {
              toast.success("Score pushed! (No devices registered for push notifications)");
            } else {
              toast.success(`Score pushed to all users! (${pushResp?.sent ?? 0} devices notified)`);
            }
          }}
          className="px-2 py-3 bg-[color-mix(in_srgb,var(--info)_10%,transparent)] hover:bg-[color-mix(in_srgb,var(--info)_20%,transparent)] text-info font-bold text-[10px] sm:text-xs rounded-xl flex flex-row justify-center items-center gap-1.5 border border-[color-mix(in_srgb,var(--info)_15%,transparent)] hover:border-[color-mix(in_srgb,var(--info)_30%,transparent)] transition active:scale-95"
        >
          <Tv2 className="w-3.5 h-3.5" /> Push Score
        </button>
        )}
        <button
          onClick={() => setConfirmAction({
            title: "Finish Match",
            message: "Are you sure you want to forcefully finish this match?",
            confirmLabel: "Finish Match",
            confirmColor: "bg-primary hover:bg-primary",
            onConfirm: () => updateMatch({ status: 'finished', winner: match.t1.games >= match.t2.games ? 1 : 2 }),
          })}
          className="px-2 py-3 bg-[color-mix(in_srgb,var(--success)_10%,transparent)] hover:bg-[color-mix(in_srgb,var(--success)_20%,transparent)] text-success font-bold text-[10px] sm:text-xs rounded-xl flex flex-row justify-center items-center gap-1.5 border border-[color-mix(in_srgb,var(--success)_20%,transparent)] hover:border-[color-mix(in_srgb,var(--success)_40%,transparent)] transition active:scale-95 shadow-[0_0_16px_color-mix(in_srgb,var(--success)_8%,transparent)]"
        >
          <Save className="w-3.5 h-3.5" /> Finish
        </button>
      </div>
    </div>
  );
}

/** Another official asked to take over scoring this match. */
export function TakeoverRequestModal({
  match,
  updateMatch,
  onApprove,
  onReject,
}: Pick<UmpireScoringScreenProps, "match" | "updateMatch"> & {
  /** Hands the match over on the server (transfer_match_scorer). */
  onApprove?: () => void;
  onReject?: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[100] bg-media/60 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto">
      <div className="bg-card border border-primary/50 rounded-[2rem] p-6 shadow-2xl shadow-primary/20 space-y-6 w-full max-w-sm animate-in zoom-in-95 fade-in duration-200">
        <div className="text-center space-y-2">
          <h3 className="text-xl font-black text-foreground">Handover Request</h3>
          <p className="text-sm text-soft">
            <span className="font-bold text-primary">{match.takeoverRequest.requesterName}</span> wants to take over umpiring this match.
          </p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={() => {
              if (onReject) onReject();
              else updateMatch({ takeoverRequest: { ...match.takeoverRequest!, status: "rejected" } });
            }}
            className="flex-1 py-3 bg-muted hover:bg-muted-strong text-foreground font-bold rounded-xl transition"
          >
            Reject
          </button>
          <button
            onClick={() => {
              if (onApprove) {
                onApprove();
                return;
              }
              updateMatch({ takeoverRequest: { ...match.takeoverRequest!, status: "approved" } });
              toast.success("Handover approved. You can now close this match.");
            }}
            className="flex-1 py-3 bg-primary hover:bg-primary/90 text-primary-foreground font-bold rounded-xl transition shadow-lg"
          >
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}
