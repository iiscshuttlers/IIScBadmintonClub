import React from "react";
import { Trophy, X, ChevronRight, Clock, CheckCircle2, Play } from "lucide-react";
import { getCourtColor, cn } from "@/lib/utils";
import { matchOutcome } from "@/lib/matchView";
import { cssVar } from "@/lib/themeColors";
import {
  isEliminatedAt,
  playerRoadmap,
  roadmapCardSides,
} from "../bracketLayout";
import { friendlySlotLabel } from "@/lib/repechageBracket";
import { formatDate, formatTime } from "@/lib/dates";
import type { BracketMatch } from "./types";

// ── Player Roadmap Modal ──────────────────────────────────────────────────────

export interface RoadmapPanelProps {
  player: string;
  matches: BracketMatch[];
  isMobile: boolean;
  onClose: () => void;
}

export function RoadmapPanel({ player, matches, isMobile, onClose }: RoadmapPanelProps) {
  const road = playerRoadmap(matches, player);
  const { roadmap } = road;

  const cardW = isMobile ? 155 : 200;

  const statusIcon = (m: BracketMatch) => {
    if (matchOutcome(m).decided) return <CheckCircle2 size={12} className="text-primary shrink-0" />;
    if (matchOutcome(m).state === "live") return <Play size={12} className="text-live shrink-0 animate-pulse" />;
    return <Clock size={12} className="text-muted-foreground shrink-0" />;
  };

  const statusLabel = (m: BracketMatch) => {
    const o = matchOutcome(m);
    if (o.decided || o.state === "live" || o.state === "cancelled") return o.statusLabel;
    if (m.team1_label === "BYE" || m.team2_label === "BYE") return "Advance";
    return "";
  };

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-media/50 backdrop-blur-sm" onClick={onClose} />

      {/* Centered modal — sits in the middle of the viewport */}
      <div
        className="fixed inset-x-3 z-50 rounded-2xl border border-border-strong shadow-2xl"
        style={{
          background: cssVar("background"),
          top: "50%",
          transform: "translateY(-50%)",
          maxWidth: 700,
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          maxHeight: isMobile ? "52vh" : "60vh",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
          <div className="min-w-0">
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-0.5">Player Roadmap</p>
            <p className={`font-black text-primary truncate ${isMobile ? "text-sm" : "text-sm"}`}>{player}</p>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 ml-3 flex items-center justify-center w-8 h-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted-strong active:bg-faint transition-colors"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scroll hint label */}
        <p className="px-4 pt-2 pb-0 text-[10px] text-muted-foreground uppercase tracking-widest shrink-0">
          ← swipe to see full path →
        </p>

        {/* Horizontally scrollable cards */}
        <div
          className="overflow-x-auto overflow-y-hidden flex-1"
          style={{ WebkitOverflowScrolling: "touch" as React.CSSProperties["WebkitOverflowScrolling"] }}
        >
          <div className="flex items-stretch gap-2 px-4 py-3" style={{ minWidth: "max-content" }}>
            {roadmap.map((m, idx) => {
              const outcome = matchOutcome(m);
              const isCompleted = outcome.decided;
              const isLive = outcome.state === "live";

              const { playerName, opponentName, effectivePlayerIsT1, playerWon, playerLost } = roadmapCardSides(m, player, road);

              const sets = outcome.games.length
                ? outcome.games.map((g) => (effectivePlayerIsT1 ? { me: g.side1, opp: g.side2 } : { me: g.side2, opp: g.side1 }))
                : null;

              const borderColor = isLive
                ? "border-live ring-1 ring-live"
                : playerWon
                ? "border-primary"
                : "border-border-strong";

              return (
                <React.Fragment key={m.id}>
                  {idx > 0 && (
                    <div className="flex items-center shrink-0">
                      <ChevronRight size={14} className="text-muted-foreground" />
                    </div>
                  )}

                  <div
                    className={`rounded-xl border ${borderColor} overflow-hidden shrink-0 flex flex-col`}
                    style={{ background: cssVar("card"), width: cardW }}
                  >
                    {/* Card header */}
                    <div className="px-2.5 py-1.5 border-b border-border-strong/50 flex items-center justify-between gap-1">
                      <div className="min-w-0">
                        <p className="text-[10px] font-black uppercase tracking-wider text-warning truncate">
                          {m.round_name ?? `Round ${m.round}`}
                        </p>
                        <p className="text-[10px] text-muted-foreground">{m.match_code}</p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0 text-right">
                        {statusIcon(m)}
                        <span className={`text-[10px] font-bold ${isLive ? "text-live" : isCompleted ? "text-primary" : "text-muted-foreground"}`}>
                          {statusLabel(m)}
                          {isLive || isCompleted || statusLabel(m) === "Advance" ? null : (
                            ((m as any).scheduled_at || m.court_number) ? (
                              <span className="flex items-center gap-1.5 text-[10px] whitespace-nowrap ml-1">
                                {m.court_number && (
                                  <span className={cn("font-black px-1.5 py-0.5 rounded-md bg-muted/80 border border-border-strong/50 shadow-sm", getCourtColor(m.court_number))}>
                                    {String(m.court_number).toUpperCase().startsWith('C') ? String(m.court_number).toUpperCase() : `C${m.court_number}`}
                                  </span>
                                )}
                                {(m as any).scheduled_at && (
                                  <span className="text-foreground font-black tracking-wide drop-shadow-sm">
                                    {formatTime((m as any).scheduled_at)}
                                    <span className="font-bold text-warning ml-1">
                                      {formatDate((m as any).scheduled_at, { year: "never" })}
                                    </span>
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-[10px] font-black text-muted-foreground ml-1 tracking-widest">TBD</span>
                            )
                          )}
                        </span>
                      </div>
                    </div>

                    {/* Player row */}
                    <div className={`px-2.5 flex items-center justify-between gap-1 border-b border-border-strong/30 ${playerWon ? "bg-primary/10" : ""}`} style={{ minHeight: 36 }}>
                      <div className="flex items-center gap-1 min-w-0">
                        {playerWon && <Trophy size={9} className="text-gold shrink-0" />}
                        <span className={`text-[10px] font-black truncate ${playerWon ? "text-gold" : playerLost ? "text-muted-foreground" : "text-foreground"}`}>
                          {friendlySlotLabel(playerName)}
                        </span>
                      </div>
                      {sets && (
                        <div className="flex gap-0.5 shrink-0">
                          {sets.map((s, i) => (
                            <span key={i} className={`text-[10px] font-mono font-bold ${s.me > s.opp ? "text-foreground" : "text-muted-foreground"}`}>
                              {s.me}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Opponent row */}
                    <div className={`px-2.5 flex items-center justify-between gap-1 ${playerLost ? "bg-warning/10" : ""}`} style={{ minHeight: 36 }}>
                      <span className={`text-[10px] font-semibold truncate ${playerLost ? "text-warning" : "text-muted-foreground"}`}>
                        {friendlySlotLabel(opponentName)}
                      </span>
                      {sets && (
                        <div className="flex gap-0.5 shrink-0">
                          {sets.map((s, i) => (
                            <span key={i} className={`text-[10px] font-mono font-bold ${s.opp > s.me ? "text-foreground" : "text-muted-foreground"}`}>
                              {s.opp}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Court */}
                    {m.court_number && (
                      <div className="px-2.5 py-1 border-t border-border-strong/30">
                        <span className="text-[10px] text-info">Court {m.court_number}</span>
                      </div>
                    )}
                  </div>
                </React.Fragment>
              );
            })}

            {/* Trophy cap or elimination notice */}
            {roadmap.length > 0 && (() => {
              const last = roadmap[roadmap.length - 1];
              if (last.round_name?.toLowerCase() === "final") return null;
              const isEliminated = isEliminatedAt(last, player);

              return (
                <>
                  <div className="flex items-center shrink-0">
                    <ChevronRight size={14} className="text-muted-foreground" />
                  </div>
                  {isEliminated ? (
                    <div
                      className="flex items-center justify-center rounded-xl border border-border-strong/30 shrink-0"
                      style={{ background: cssVar("card"), width: 72, minHeight: 80 }}
                    >
                      <div className="text-center px-1">
                        <p className="text-base leading-none mb-1">🏸</p>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-widest leading-tight">Good game!</p>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="flex items-center justify-center rounded-xl border border-border-strong/40 shrink-0"
                      style={{ background: cssVar("card"), width: 60, minHeight: 80 }}
                    >
                      <div className="text-center">
                        <Trophy size={18} className="text-gold/25 mx-auto mb-0.5" />
                        <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Final</p>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      </div>
    </>
  );
}
