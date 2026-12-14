import { cssVar, cssVarAlpha, type ThemeColorToken } from "@/lib/themeColors";
import { type OverlayGlass } from "./overlayPresets";
import { type MatchData } from "./types";

interface ScoreboardOverlayProps {
  liveMatch: MatchData | null;
  cardGlass: OverlayGlass;
  serverDotColor: ThemeColorToken;
  scoreTextColor: ThemeColorToken;
}

/** Live BWF-style scoreboard card shown over the camera viewfinder. */
export function ScoreboardOverlay({ liveMatch, cardGlass, serverDotColor, scoreTextColor }: ScoreboardOverlayProps) {
  return (
    <div className="absolute bottom-6 left-4 right-4 sm:left-8 sm:right-auto z-20 pointer-events-none">
      <div
        style={{ backgroundColor: cssVarAlpha(cardGlass.token, cardGlass.alpha) }}
        className="backdrop-blur-xl border border-border-strong/50 rounded-2xl shadow-[0_12px_40px_var(--scrim)] overflow-hidden max-w-md w-full animate-in fade-in slide-in-from-bottom-4 duration-500"
      >
        {/* Accent top gradient */}
        <div className="h-0.5 bg-gradient-to-r from-success via-accent to-info" />
        
        {/* Header Bar */}
        <div className="px-4 py-2 border-b border-border/50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-live animate-pulse shadow-[0_0_6px_color-mix(in_srgb,var(--live)_70%,transparent)]" />
            <span className="bg-info/90 text-info-foreground px-2 py-0.5 rounded-md font-black tracking-wider text-[10px] uppercase">
              {liveMatch?.category || "LIVE"}
            </span>
            <span className="text-muted-foreground font-bold truncate max-w-[140px] text-[11px]">
              {liveMatch?.round_name || "Court Match"}
            </span>
          </div>

          {/* Special Badges */}
          <div className="flex items-center gap-1">
            {liveMatch?.live_score?.is_deuce && (
              <span className="bg-warning/15 text-warning border border-warning/30 px-1.5 py-0.5 rounded-md font-black text-[10px] tracking-wider animate-pulse">
                ⚡ DEUCE
              </span>
            )}
            {liveMatch?.live_score?.is_match_point && (
              <span className="bg-danger/20 text-danger border border-danger/30 px-1.5 py-0.5 rounded-md font-black text-[10px] tracking-wider animate-bounce">
                🔥 MATCH PT
              </span>
            )}
            {liveMatch?.live_score?.is_game_point && !liveMatch?.live_score?.is_match_point && (
              <span className="bg-info/20 text-info border border-info/30 px-1.5 py-0.5 rounded-md font-black text-[10px] tracking-wider">
                GAME PT
              </span>
            )}
          </div>
        </div>

        {/* Teams & Scores */}
        <div className="p-2.5 space-y-1.5">
          {/* Team 1 Row */}
          <div className="flex items-center justify-between rounded-xl px-3 py-2 transition-all duration-300"
            style={{
              backgroundColor: liveMatch?.live_score?.server === 1 ? cssVarAlpha("team-1", 0.08) : cssVarAlpha("muted", 0.5),
              borderWidth: "1px",
              borderColor: liveMatch?.live_score?.server === 1 ? cssVarAlpha("team-1", 0.2) : cssVarAlpha("border-strong", 0.3),
            }}
          >
            <div className="flex items-center gap-2.5 truncate pr-2">
              <div
                className="w-2 h-2 rounded-full shrink-0 transition-all duration-300 animate-pulse"
                style={{
                  backgroundColor: liveMatch?.live_score?.server === 1 ? cssVar(serverDotColor) : cssVar("faint"),
                  boxShadow: liveMatch?.live_score?.server === 1 ? `0 0 10px ${cssVar(serverDotColor)}` : "none"
                }}
              />
              <span className="text-foreground font-black text-sm tracking-tight truncate">
                {liveMatch?.team1_label || "Team 1"}
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-muted-foreground text-[10px] font-bold tabular-nums">
                {liveMatch?.live_score?.t1_sets || 0}
              </span>
              <span
                className="text-2xl font-black tabular-nums min-w-[2ch] text-center rounded-lg px-2 py-0.5 transition-all duration-200"
                style={{
                  color: cssVar(scoreTextColor),
                  backgroundColor: cssVarAlpha("background", 0.7),
                  textShadow: `0 0 16px ${cssVarAlpha(scoreTextColor, 0.38)}`,
                }}
              >
                {liveMatch?.live_score?.t1_points ?? 0}
              </span>
            </div>
          </div>

          {/* Team 2 Row */}
          <div className="flex items-center justify-between rounded-xl px-3 py-2 transition-all duration-300"
            style={{
              backgroundColor: liveMatch?.live_score?.server === 2 ? cssVarAlpha("team-2", 0.08) : cssVarAlpha("muted", 0.5),
              borderWidth: "1px",
              borderColor: liveMatch?.live_score?.server === 2 ? cssVarAlpha("team-2", 0.2) : cssVarAlpha("border-strong", 0.3),
            }}
          >
            <div className="flex items-center gap-2.5 truncate pr-2">
              <div
                className="w-2 h-2 rounded-full shrink-0 transition-all duration-300 animate-pulse"
                style={{
                  backgroundColor: liveMatch?.live_score?.server === 2 ? cssVar(serverDotColor) : cssVar("faint"),
                  boxShadow: liveMatch?.live_score?.server === 2 ? `0 0 10px ${cssVar(serverDotColor)}` : "none"
                }}
              />
              <span className="text-foreground font-black text-sm tracking-tight truncate">
                {liveMatch?.team2_label || "Team 2"}
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-muted-foreground text-[10px] font-bold tabular-nums">
                {liveMatch?.live_score?.t2_sets || 0}
              </span>
              <span
                className="text-2xl font-black tabular-nums min-w-[2ch] text-center rounded-lg px-2 py-0.5 transition-all duration-200"
                style={{
                  color: cssVar(scoreTextColor),
                  backgroundColor: cssVarAlpha("background", 0.7),
                  textShadow: `0 0 16px ${cssVarAlpha(scoreTextColor, 0.38)}`,
                }}
              >
                {liveMatch?.live_score?.t2_points ?? 0}
              </span>
            </div>
          </div>
        </div>

        {/* Sets history footer */}
        {liveMatch?.sets_history && liveMatch.sets_history.length > 0 && (
          <div className="px-4 py-1.5 border-t border-border/40 flex items-center justify-between text-[10px] text-muted-foreground font-bold">
            <span className="uppercase tracking-wider">Sets</span>
            <span className="text-soft font-mono">{liveMatch.sets_history.join(" · ")}</span>
          </div>
        )}
      </div>
    </div>
  );
}
