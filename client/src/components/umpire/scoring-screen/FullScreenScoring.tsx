import { useEffect, useState } from "react";
import { Minimize2, Undo2, Timer } from "lucide-react";
import type { BwfMatchState } from "@/types/umpire";
import { ScorerLockBanner } from "./ScorerLockBanner";

function useLandscape(): boolean {
  const query = "(orientation: landscape)";
  const [landscape, setLandscape] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const onChange = () => setLandscape(mq.matches);
    onChange();
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return landscape;
}

const sideName = (side: BwfMatchState["t1"]) =>
  side.teamName && !side.p2Name ? side.teamName : side.p2Name ? `${side.p1Name} / ${side.p2Name}` : side.p1Name;

/**
 * Full-screen scoring: the two sides as big tap halves (side by side in
 * landscape, stacked in portrait), in the order they stand on court. The top
 * bar keeps Undo last rally and the way out; the bottom bar has Let, Fault
 * and the break timer. Everything else lives on the normal scoring screen.
 */
export function FullScreenScoring({
  match,
  currentGameNum,
  isSyncing,
  addPoint,
  undoLastRally,
  callLet,
  callServiceFault,
  breakSecondsLeft,
  endBreak,
  onExit,
  scorerLock,
  handoverRequested,
  requestHandover,
  takeOverNow,
  onLeave,
}: {
  match: BwfMatchState;
  currentGameNum: number;
  isSyncing?: boolean;
  addPoint: (team: 1 | 2) => void;
  undoLastRally?: () => void;
  callLet: () => void;
  callServiceFault: (team: 1 | 2) => void;
  breakSecondsLeft: number | null;
  endBreak: () => void;
  onExit: () => void;
  scorerLock?: { name: string } | null;
  handoverRequested?: boolean;
  requestHandover?: () => void;
  takeOverNow?: () => void;
  onLeave?: () => void;
}) {
  const landscape = useLandscape();
  const order: (1 | 2)[] = match.endsSwapped ? [2, 1] : [1, 2];
  const locked = Boolean(scorerLock);
  // Big enough to read from the umpire's chair, bounded by the half it sits in.
  const scoreSize = landscape ? "min(24vw, 46vh)" : "min(42vw, 24vh)";
  const nameSize = landscape ? "min(3.2vw, 5.5vh)" : "min(5.5vw, 3vh)";

  const clock = (s: number) =>
    `${s < 0 ? "-" : ""}${Math.floor(Math.abs(s) / 60).toString().padStart(2, "0")}:${(Math.abs(s) % 60).toString().padStart(2, "0")}`;

  return (
    <div
      className="fixed inset-0 z-[10050] flex select-none flex-col bg-background text-foreground"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Full-screen scoring"
      data-testid="umpire-fullscreen"
    >
      {/* Top bar */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-black uppercase tracking-wider text-muted-foreground">
            Game {currentGameNum}
            {match.setsHistory.length > 0 && <span className="normal-case tracking-normal"> · {match.setsHistory.join(", ")}</span>}
          </p>
        </div>
        {undoLastRally && (
          <button
            type="button"
            onClick={undoLastRally}
            disabled={locked}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-strong bg-card px-3 text-sm font-black text-foreground disabled:opacity-50"
            data-testid="fullscreen-undo"
          >
            <Undo2 className="h-4 w-4" aria-hidden /> Undo rally
          </button>
        )}
        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-muted-foreground hover:text-foreground"
          aria-label="Leave full screen"
          data-testid="fullscreen-exit"
        >
          <Minimize2 className="h-4 w-4" aria-hidden /> Exit
        </button>
      </div>

      {scorerLock && (
        <ScorerLockBanner
          compact
          name={scorerLock.name}
          handoverRequested={handoverRequested}
          onRequest={requestHandover}
          onTakeOver={takeOverNow}
          onLeave={onLeave}
        />
      )}

      {/* Tap halves */}
      <div className={`flex min-h-0 flex-1 ${landscape ? "flex-row" : "flex-col"} gap-1.5 p-1.5`}>
        {order.map((team) => {
          const side = team === 1 ? match.t1 : match.t2;
          const serving = match.serverTeam === team;
          const teamVar = team === 1 ? "var(--team-1)" : "var(--team-2)";
          return (
            <button
              key={team}
              type="button"
              disabled={isSyncing || locked}
              onClick={() => addPoint(team)}
              aria-label={`Add point for ${sideName(side) || `side ${team}`}`}
              data-testid={`fullscreen-point-t${team}`}
              style={{ ["--team" as string]: teamVar }}
              className={`flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border-4 px-2 transition-transform active:scale-[0.98] disabled:opacity-70 ${
                serving
                  ? "border-[color-mix(in_srgb,var(--team)_70%,transparent)] bg-[color-mix(in_srgb,var(--team)_14%,transparent)]"
                  : "border-border bg-card"
              }`}
            >
              <span className="max-w-full truncate font-black text-foreground" style={{ fontSize: nameSize }}>
                {side.p1Name}
              </span>
              {side.p2Name && (
                <span className="-mt-1 max-w-full truncate font-bold text-soft" style={{ fontSize: nameSize }}>
                  {side.p2Name}
                </span>
              )}
              <span className={`text-xs font-black uppercase tracking-widest ${serving ? "text-team" : "text-muted-foreground"}`}>
                {serving ? "● Serving" : "Receiving"}
              </span>
              <span
                className="font-black leading-none tabular-nums text-team"
                style={{ fontSize: scoreSize }}
                data-testid={`fullscreen-score-t${team}`}
              >
                {side.score}
              </span>
              <span className="flex gap-1.5" aria-label={`${side.games} game${side.games === 1 ? "" : "s"} won`}>
                {Array.from({ length: Math.ceil((match.bestOfSets || 1) / 2) }).map((_, i) => (
                  <span key={i} className={`h-3 w-3 rounded-full ${i < side.games ? "bg-warning" : "border border-border-strong bg-muted"}`} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bottom bar */}
      <div className="grid shrink-0 grid-cols-3 gap-1.5 border-t border-border p-1.5">
        <button
          type="button"
          onClick={callLet}
          disabled={locked}
          className="min-h-[44px] rounded-xl border border-border bg-card text-sm font-black text-foreground disabled:opacity-50"
        >
          Let
        </button>
        <button
          type="button"
          onClick={() => callServiceFault(match.serverTeam)}
          disabled={locked}
          className="min-h-[44px] rounded-xl border border-border bg-card text-sm font-black text-foreground disabled:opacity-50"
        >
          Service fault
        </button>
        {breakSecondsLeft !== null ? (
          <button
            type="button"
            onClick={endBreak}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-warning/40 bg-warning/10 text-sm font-black tabular-nums text-warning"
          >
            <Timer className="h-4 w-4" aria-hidden /> {clock(breakSecondsLeft)} · End
          </button>
        ) : (
          <span className="flex min-h-[44px] items-center justify-center rounded-xl text-xs font-bold text-muted-foreground">
            {match.serverTeam === 1 ? match.t1.score : match.t2.score}–{match.serverTeam === 1 ? match.t2.score : match.t1.score} on serve
          </span>
        )}
      </div>
    </div>
  );
}
