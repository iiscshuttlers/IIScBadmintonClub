import type { UmpireScoringScreenProps } from "./types";
import { X, Maximize2 } from "lucide-react";

/** Live / finished status, match summary, Exit and offline-sync badges. */
export function ScoringHeader({
  match,
  currentGameNum,
  handleClose,
  offlineSync,
  onFullScreen,
}: Pick<UmpireScoringScreenProps, "match" | "currentGameNum" | "handleClose" | "offlineSync"> & {
  /** Optional full-screen scoring; shown while the match is in play. */
  onFullScreen?: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 mb-3 mt-2">
      <div className="min-w-0 flex-1">
        {match.status !== "finished" ? (
          <>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-danger/15 border border-danger/30 backdrop-blur-sm shadow-[0_0_8px_color-mix(in_srgb,var(--danger)_10%,transparent)]">
                <span className="w-1.5 h-1.5 rounded-full bg-danger animate-pulse shadow-[0_0_8px_color-mix(in_srgb,var(--danger)_80%,transparent)]" />
                <span className="text-[10px] sm:text-xs font-black text-live uppercase tracking-[0.15em]">Live</span>
              </span>
              <span className="text-[10px] sm:text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Game {currentGameNum}</span>
            </div>
            <div className="text-muted-foreground text-[10px] sm:text-[11px] font-bold truncate">
              {match.isFriendly ? "Friendly" : `Tournament · ${match.matchNumber || "—"}`} · {match.inferredCategory || match.category} · BO{match.bestOfSets || 1} ({match.pointsToWin || 30}pts)
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-black text-success uppercase tracking-widest">Match Finished</span>
            <div className="text-muted-foreground text-[10px] sm:text-[11px] font-bold truncate">
              {match.isFriendly ? "Friendly" : `Tournament · ${match.matchNumber || "—"}`} · {match.inferredCategory || match.category}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col items-end gap-1.5 shrink-0">
        {onFullScreen && match.status === "playing" && (
          <button
            type="button"
            onClick={onFullScreen}
            className="min-h-[36px] px-3 py-1.5 bg-primary/10 hover:bg-primary/20 text-primary font-bold text-[11px] sm:text-xs rounded-full flex items-center gap-1.5 border border-primary/30 transition"
            title="Big tap halves, landscape when the phone allows it. Optional: your choice is remembered."
            data-testid="fullscreen-enter"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden /> Full screen
          </button>
        )}
        <button
          onClick={() => handleClose()}
          className="px-3 py-1.5 bg-muted/40 hover:bg-muted-strong/60 text-muted-foreground hover:text-foreground font-bold text-[10px] sm:text-xs rounded-full flex justify-center items-center gap-1.5 border border-border-strong/50 hover:border-border-strong backdrop-blur-sm transition cursor-pointer shadow-sm"
        >
          <X className="w-3.5 h-3.5" /> Exit
        </button>
        {offlineSync.isOffline && (
          <span className="px-2.5 py-1 bg-warning/10 border border-warning/30 text-warning font-bold text-[10px] sm:text-[10px] rounded-full flex justify-center items-center gap-1.5 animate-pulse backdrop-blur-sm">
            ⚡ Saved on device ({offlineSync.queuedCount})
          </span>
        )}
        {!offlineSync.isOffline && offlineSync.syncStatus === "syncing" && (
          <span className="px-2.5 py-1 bg-info/10 border border-info/30 text-info font-bold text-[10px] sm:text-[10px] rounded-full">
            Syncing saved score…
          </span>
        )}
        {!offlineSync.isOffline && offlineSync.syncStatus === "error" && (
          <span role="alert" className="px-2.5 py-1 bg-danger/10 border border-danger/30 text-danger font-bold text-[10px] sm:text-[10px] rounded-full">
            Score sync needs retry ({offlineSync.queuedCount})
          </span>
        )}
      </div>
    </div>
  );
}
