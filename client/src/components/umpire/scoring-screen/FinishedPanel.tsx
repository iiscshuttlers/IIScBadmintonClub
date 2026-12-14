import type { ConfirmActionState, UmpireScoringScreenProps } from "./types";
import {
  Trophy,
  Save,
  RefreshCw,
  Edit2,
  Loader2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { MatchService } from "@/services/matchService";

/** Result screen after the match: winner, edit score, save, push, close or resume. */
export function FinishedPanel({
  match,
  updateMatch,
  saveMatchToProfile,
  handleClose,
  isSaving,
  hasSaved,
  setDirectSetsText,
  setDirectWinner,
  setIsDirectScoreOpen,
  setConfirmAction,
  practice = false,
}: Pick<
  UmpireScoringScreenProps,
  | "practice"
  | "match"
  | "updateMatch"
  | "saveMatchToProfile"
  | "handleClose"
  | "isSaving"
  | "hasSaved"
  | "setDirectSetsText"
  | "setDirectWinner"
  | "setIsDirectScoreOpen"
> & {
  setConfirmAction: React.Dispatch<React.SetStateAction<ConfirmActionState | null>>;
}) {
  return (
    <div className="text-center py-2">
      <div className="flex flex-col items-center gap-1 mb-3">
        <div className="w-12 h-12 rounded-2xl bg-gold/10 border border-gold/20 flex items-center justify-center mb-1 shadow-[0_0_24px_color-mix(in_srgb,var(--gold)_12%,transparent)]">
          <Trophy className="w-6 h-6 text-gold drop-shadow-[0_0_10px_color-mix(in_srgb,var(--gold)_50%,transparent)]" />
        </div>
        <h2 className="text-xl font-black tracking-tight text-foreground">{match.retiredTeam ? "Match Retired" : "Match Finished!"}</h2>
      </div>

      <div className="mx-auto max-w-xs mb-4 px-4 py-3 rounded-2xl bg-gold/[0.07] border border-gold/20 backdrop-blur-sm">
        <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-1">Winner</div>
        <p className="text-base font-black text-gold leading-tight">
          {match.winner === 1
            ? (match.t1.p1Name + (match.t1.p2Name ? ` / ${match.t1.p2Name}` : ""))
            : (match.t2.p1Name + (match.t2.p2Name ? ` / ${match.t2.p2Name}` : ""))}
        </p>
        <p className="text-success font-black text-sm mt-1 tabular-nums">
          {match.setsHistory.join("  ·  ")}{match.retiredTeam ? ` (T${match.retiredTeam} Retired)` : ""}
        </p>
      </div>

      <div className="flex flex-row items-center justify-center gap-2 max-w-sm mx-auto">
        <button
          type="button"
          onClick={() => {
            setDirectSetsText(match.setsHistory.join(","));
            setDirectWinner(match.winner || null);
            setIsDirectScoreOpen(true);
          }}
          className="flex-1 px-3 py-2.5 bg-muted hover:bg-muted-strong text-soft hover:text-foreground rounded-xl font-bold text-[10px] uppercase tracking-wider border border-border-strong/80 flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95"
        >
          <Edit2 className="w-3.5 h-3.5 text-primary" /> Edit Score
        </button>
        <button
          disabled={isSaving}
          onClick={saveMatchToProfile}
          className={`flex-1 px-3 py-2.5 rounded-xl font-black text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer active:scale-95 ${
            hasSaved
              ? "bg-[color-mix(in_srgb,var(--success)_15%,transparent)] text-success border border-[color-mix(in_srgb,var(--success)_25%,transparent)] hover:bg-[color-mix(in_srgb,var(--success)_25%,transparent)]"
              : "bg-gradient-to-r from-warning to-secondary hover:from-warning/90 hover:to-secondary/90 text-warning-foreground shadow-[0_0_20px_color-mix(in_srgb,var(--warning)_25%,transparent)]"
          }`}
        >
          {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} {isSaving ? "Saving..." : hasSaved ? "Save Again" : "Save Result"}
        </button>
        {!practice && (
        <button
          disabled={isSaving}
          onClick={() => {
            MatchService.upsertLiveMatch(match.id, match)
              .then(() => toast.success("Score pushed to Live Feed"))
              .catch(() => toast.error("Failed to push score"));
          }}
          className="flex-1 px-3 py-2.5 bg-[color-mix(in_srgb,var(--info)_10%,transparent)] hover:bg-[color-mix(in_srgb,var(--info)_20%,transparent)] text-info rounded-xl font-bold text-[10px] uppercase tracking-wider border border-[color-mix(in_srgb,var(--info)_20%,transparent)] flex items-center justify-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer active:scale-95"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Push Score
        </button>
        )}
        <button
          disabled={isSaving}
          onClick={() => handleClose()}
          className="px-3 py-2.5 bg-foreground/[0.04] hover:bg-foreground/[0.08] text-soft rounded-xl font-bold text-[10px] uppercase tracking-wider border border-foreground/[0.08] flex items-center justify-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer active:scale-95"
        >
          <X className="w-3.5 h-3.5 text-danger" /> Close
        </button>
      </div>
      <button
        onClick={() => {
          const maxSets = match.bestOfSets || 1;
          if (match.setsHistory.length >= maxSets) {
            setConfirmAction({
              title: "Resume Match?",
              message: `This is a Best-of-${maxSets} match and ${match.setsHistory.length} set${match.setsHistory.length > 1 ? "s have" : " has"} been played. Are you sure you want to add another set?`,
              confirmLabel: "Resume Anyway",
              confirmColor: "bg-warning hover:bg-warning/90",
              onConfirm: () => updateMatch({ status: "playing", winner: undefined, retiredTeam: undefined }),
            });
          } else {
            updateMatch({ status: "playing", winner: undefined, retiredTeam: undefined });
          }
        }}
        className="mt-3 text-[10px] font-bold text-muted-foreground hover:text-muted-foreground/80 uppercase tracking-widest underline underline-offset-2 block mx-auto cursor-pointer transition"
      >
        Wait, add a set / resume match
      </button>
    </div>
  );
}
