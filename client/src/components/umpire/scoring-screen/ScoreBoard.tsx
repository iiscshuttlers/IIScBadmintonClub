import type { UmpireScoringScreenProps } from "./types";
import {
  Minus,
  Timer,
} from "lucide-react";
import type { CardTarget } from "@/types/umpire";

/** Running break / interval timer with elapsed time and an End button. */
export function BreakTimerBanner({
  breakSecondsLeft,
  breakTotalSeconds,
  breakLabel,
  endBreak,
}: Pick<UmpireScoringScreenProps, "breakSecondsLeft" | "breakTotalSeconds" | "breakLabel" | "endBreak">) {
  return (
    <div className="w-full bg-warning/[0.07] border border-warning/20 rounded-2xl mb-3 overflow-hidden backdrop-blur-sm">
      <div className="h-0.5 bg-muted">
        <div
          className={`h-full transition-all duration-1000 ${breakSecondsLeft < 0 ? 'bg-danger' : 'bg-warning'}`}
          style={{ width: breakTotalSeconds ? `${Math.min(100, ((breakTotalSeconds - breakSecondsLeft) / breakTotalSeconds) * 100)}%` : '0%' }}
        />
      </div>
      <div className="flex items-center justify-between px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-warning/10 border border-warning/20 flex items-center justify-center shrink-0">
            <Timer className="w-4 h-4 text-warning animate-pulse" />
          </div>
          <div>
            <div className="text-warning font-black text-[10px] sm:text-xs uppercase tracking-widest">{breakLabel || "Break"}</div>
            <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
              Elapsed: {(() => {
                const elapsed = (breakTotalSeconds ?? breakSecondsLeft) - breakSecondsLeft;
                return `${Math.floor(Math.abs(elapsed) / 60).toString().padStart(2, "0")}:${(Math.abs(elapsed) % 60).toString().padStart(2, "0")}`;
              })()}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`font-black text-xl sm:text-2xl tabular-nums tracking-tighter ${breakSecondsLeft < 0 ? 'text-danger drop-shadow-[0_0_12px_color-mix(in_srgb,var(--danger)_50%,transparent)]' : 'text-warning drop-shadow-[0_0_12px_color-mix(in_srgb,var(--warning)_30%,transparent)]'}`}>
            {breakSecondsLeft < 0 ? "-" : ""}{Math.floor(Math.abs(breakSecondsLeft) / 60).toString().padStart(2, "0")}:{(Math.abs(breakSecondsLeft) % 60).toString().padStart(2, "0")}
          </span>
          <button onClick={endBreak} className="px-3 py-1.5 bg-foreground/[0.06] hover:bg-foreground/[0.1] text-soft font-bold text-[10px] rounded-xl border border-foreground/[0.08] transition backdrop-blur-sm shrink-0">
            End
          </button>
        </div>
      </div>
    </div>
  );
}

/** The two tap-to-score team cards (serving state, games won, card badges). */
export function ScoreCards({
  match,
  cards,
  isSyncing,
  addPoint,
  deductPoint,
}: Pick<UmpireScoringScreenProps, "match" | "cards" | "isSyncing" | "addPoint" | "deductPoint">) {
  const cardBadge = (target: CardTarget) => {
    const c = cards[target];
    if (!c || !c.length) return null;
    const last = c[c.length - 1];
    return (
      <span
        className={`inline-block w-2.5 h-2.5 rounded-sm ml-1 ${
          last === "yellow" ? "bg-warning" : last === "red" ? "bg-danger" : "bg-card border border-foreground"
        }`}
        title={`${c.length} card(s)`}
      />
    );
  };

  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-4 md:gap-6 [--card-gap:0.5rem] sm:[--card-gap:1rem] md:[--card-gap:1.5rem]">
      {([1, 2] as const).map((team) => {
        const t = team === 1 ? match.t1 : match.t2;
        const isServing = match.serverTeam === team;
        const swapOffset =
          team === 1
            ? "translateX(calc(100% + var(--card-gap)))"
            : "translateX(calc(-100% - var(--card-gap)))";
        const teamVar = team === 1 ? "var(--team-1)" : "var(--team-2)";
        const teamGradient = isServing
          ? "bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--team)_22%,transparent),color-mix(in_srgb,var(--team)_6%,transparent))] border-[color-mix(in_srgb,var(--team)_60%,transparent)] shadow-[0_0_40px_color-mix(in_srgb,var(--team)_15%,transparent)]"
          : "bg-gradient-to-b from-muted/60 to-card/40 border-border-strong/40";
        const scoreGlow = isServing
          ? "text-team drop-shadow-[0_0_20px_color-mix(in_srgb,var(--team)_40%,transparent)]"
          : "text-team";
        const servingColor = "text-team";
        const servingDotColor = "bg-team shadow-[0_0_8px_color-mix(in_srgb,var(--team)_60%,transparent)]";

        return (
          <div
            key={team}
            data-testid={`btn-add-point-t${team}`}
            role="button"
            tabIndex={isSyncing ? -1 : 0}
            aria-disabled={isSyncing}
            aria-label={`Add point for ${t.teamName || t.p1Name || `team ${team}`}`}
            onClick={() => !isSyncing && addPoint(team)}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget || isSyncing) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                addPoint(team);
              }
            }}
            style={{ transform: match.endsSwapped ? swapOffset : "translateX(0)", ["--team" as any]: teamVar }}
            className={`relative cursor-pointer select-none rounded-[1.25rem] sm:rounded-3xl border-2 p-2 sm:p-4 md:p-6 flex flex-col items-center backdrop-blur-sm transition-[transform,background-color,border-color,box-shadow] duration-500 ease-in-out active:duration-75 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-foreground/70 ${teamGradient}`}
          >
            <button
              onClick={(e) => { e.stopPropagation(); deductPoint(team); }}
              className="absolute top-2 left-2 w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-foreground/10 hover:bg-foreground/15 backdrop-blur-sm flex items-center justify-center border border-foreground/10 z-10 transition"
              aria-label="Deduct point"
            >
              <Minus className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-muted-foreground" />
            </button>

            <div className="text-center px-5 w-full min-w-0">
              <h3 className="text-[10px] sm:text-sm md:text-lg font-black truncate leading-tight w-full text-foreground/90">
                {t.p1Name}{cardBadge(team === 1 ? "t1p1" : "t2p1")}
              </h3>
              {t.p2Name && (
                <h3 className="text-[10px] sm:text-sm md:text-lg font-black truncate leading-tight w-full text-foreground/70">
                  {t.p2Name}{cardBadge(team === 1 ? "t1p2" : "t2p2")}
                </h3>
              )}
            </div>

            <div className="h-4 md:h-5 mt-0.5 flex items-center justify-center">
              {isServing ? (
                <span className={`inline-flex items-center gap-1 ${servingColor} text-[10px] sm:text-[10px] md:text-xs font-black uppercase tracking-widest`}>
                  <span className={`w-1.5 h-1.5 md:w-2 md:h-2 rounded-full ${servingDotColor} animate-pulse`} /> Serving
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-muted-foreground text-[10px] sm:text-[10px] md:text-xs font-bold uppercase tracking-widest">
                  <span className="w-1.5 h-1.5 md:w-2 md:h-2 rounded-full bg-faint" /> Receiving
                </span>
              )}
            </div>

            <div data-testid={`t${team}-score`} className={`text-[4.5rem] sm:text-[7rem] md:text-[9rem] leading-none font-black tracking-tighter tabular-nums transition-all duration-300 ${scoreGlow}`}>
              {t.score}
            </div>

            <div className="mt-1.5 sm:mt-2 flex justify-center gap-1.5">
              {Array.from({ length: Math.ceil(match.bestOfSets / 2) }).map((_, i) => (
                <div key={i} className={`w-2 h-2 sm:w-3 sm:h-3 rounded-full transition-all ${i < t.games ? "bg-warning shadow-[0_0_10px_color-mix(in_srgb,var(--warning)_50%,transparent)] scale-110" : "bg-muted-strong/60 border border-border-strong/50"}`} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
