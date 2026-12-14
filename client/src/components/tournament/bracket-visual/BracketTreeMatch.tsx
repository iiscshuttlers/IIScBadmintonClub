import type React from "react";
import type { PublishedSeeds } from "@/lib/seeding";
import type { BracketMatch } from "./types";
import { Trophy } from "lucide-react";
import { getCourtColor, cn } from "@/lib/utils";
import { matchOutcome } from "@/lib/matchView";
import {
  COL_W,
  LABEL_H,
  MATCH_H,
  MATCH_W,
  PADDING,
  isPlaceholderLabel,
} from "../bracketLayout";
import { friendlySlotLabel } from "@/lib/repechageBracket";
import { formatDate, formatTime } from "@/lib/dates";
import { sideSeeds, SeedTag, CAT_BOX_COLORS_DARK } from "./bracketVisualHelpers";

interface BracketTreeMatchProps {
  match: BracketMatch;
  ri: number;
  y: number;
  seeds?: PublishedSeeds | null;
  pathSet: Set<string>;
  enablePathHighlight: boolean;
  selectedPlayer: string | null;
  setSelectedPlayer: React.Dispatch<React.SetStateAction<string | null>>;
  category: string;
  playerRowH: number;
}

/** One match box of the in-page tree view (the fullscreen view uses MatchCard). */
export function BracketTreeMatch({ match: m, ri, y, seeds, pathSet, enablePathHighlight, selectedPlayer, setSelectedPlayer, category, playerRowH }: BracketTreeMatchProps) {
  // Shared status rules (WP6): walkovers are decided, live never shows a winner.
  const outcome = matchOutcome(m);
  const isCompleted = outcome.decided;
  const isLive = outcome.state === "live";
  const t1 = m.team1_label ?? "TBD";
  const t2 = m.team2_label ?? "TBD";
  const [s1, s2] = sideSeeds(m, seeds);
  const t1Won = outcome.t1Won;
  const t2Won = outcome.t2Won;
  
  const isMatchOnPath = pathSet.has(m.id);
  const opacity = enablePathHighlight && selectedPlayer && !isMatchOnPath ? 0.3 : 1;
  
  const sets = outcome.games.length ? outcome.games.map((g) => ({ t1: g.side1, t2: g.side2 })) : null;

  return (
    <div
      key={m.id}
      className={`absolute flex flex-col justify-center transition-opacity duration-300 ${isMatchOnPath ? 'z-10' : 'z-0'}`}
      style={{
        left: PADDING + ri * COL_W,
        top: PADDING + y + LABEL_H,
        width: MATCH_W,
        height: MATCH_H,
        opacity
      }}
    >
      <div className={cn("flex flex-col border rounded overflow-hidden", isMatchOnPath ? 'border-primary ring-2 ring-primary/20 shadow-lg shadow-primary/10' : 'border-border-strong/80 shadow-md', CAT_BOX_COLORS_DARK[category || ""] || "bg-card")}>
        {/* Match header */}
        <div className={`flex justify-between items-center px-2 py-1 text-[10px] font-black uppercase tracking-widest ${isCompleted ? 'bg-muted/80 text-muted-foreground' : isLive ? 'bg-warning/20 text-warning' : 'bg-muted/50 text-muted-foreground'}`}>
          <span>{m.match_code}</span>
          <span className="flex items-center gap-1">
            {isCompleted || outcome.state === "cancelled" ? (
              <span className="text-muted-foreground">{outcome.statusLabel}</span>
            ) : (
              isLive ? (
                <span className="flex items-center gap-1 text-warning font-bold">
                  Live
                  {m.court_number && (
                    <span className={cn("font-black px-1.5 py-0.5 rounded-md text-[10px] bg-muted/80 border border-border-strong/50 shadow-sm", getCourtColor(m.court_number))}>
                      {String(m.court_number).toUpperCase().startsWith('C') ? String(m.court_number).toUpperCase() : `C${m.court_number}`}
                    </span>
                  )}
                </span>
              ) : (m as any).scheduled_at ? (
                <span className="flex items-center gap-1 text-[10px]">
                  {m.court_number && (
                    <span className={cn("font-black px-1.5 py-0.5 rounded-md bg-muted/80 border border-border-strong/50 shadow-sm", getCourtColor(m.court_number))}>
                      {String(m.court_number).toUpperCase().startsWith('C') ? String(m.court_number).toUpperCase() : `C${m.court_number}`}
                    </span>
                  )}
                  <span className="text-foreground font-black tracking-wide drop-shadow-sm">
                    {formatTime((m as any).scheduled_at)}
                    <span className="font-bold text-warning ml-1">
                      {formatDate((m as any).scheduled_at, { year: "never" })}
                    </span>
                  </span>
                </span>
              ) : (
                <span className="text-[10px] font-black text-muted-foreground tracking-widest">TBD</span>
              )
            )}
            {isLive && <span className="animate-pulse w-1.5 h-1.5 rounded-full bg-live" />}
          </span>
        </div>
        {/* Players + scores */}
        <div className="flex">
          <div className="flex-1 min-w-0 flex flex-col">
            <div
              onClick={enablePathHighlight && !isPlaceholderLabel(t1) ? () => setSelectedPlayer(selectedPlayer === t1 ? null : t1) : undefined}
              style={{ minHeight: playerRowH }}
              className={`flex-1 flex items-center gap-1 px-2 border-b border-border-strong/50 ${t1Won ? "bg-gold/20" : ""} ${enablePathHighlight && !isPlaceholderLabel(t1) ? "cursor-pointer active:bg-muted-strong/50" : ""}`}
            >
              <span className={`flex-1 text-[11px] font-bold truncate leading-tight ${t1Won ? "text-gold" : "text-soft"}`}>{friendlySlotLabel(t1)}</span>
              <SeedTag seed={s1} />
              {t1Won && <Trophy size={11} className="text-gold shrink-0" />}
            </div>
            <div
              onClick={enablePathHighlight && !isPlaceholderLabel(t2) ? () => setSelectedPlayer(selectedPlayer === t2 ? null : t2) : undefined}
              style={{ minHeight: playerRowH }}
              className={`flex-1 flex items-center gap-1 px-2 ${t2Won ? "bg-gold/20" : ""} ${enablePathHighlight && !isPlaceholderLabel(t2) ? "cursor-pointer active:bg-muted-strong/50" : ""}`}
            >
              <span className={`flex-1 text-[11px] font-bold truncate leading-tight ${t2Won ? "text-gold" : "text-soft"}`}>{friendlySlotLabel(t2)}</span>
              <SeedTag seed={s2} />
              {t2Won && <Trophy size={11} className="text-gold shrink-0" />}
            </div>
          </div>
          {isCompleted && sets && (
            <div className="flex shrink-0 border-l border-border-strong/50">
              {sets.map((s, i) => (
                <div key={i} className={`flex flex-col${i < sets.length - 1 ? " border-r border-border-strong/30" : ""}`} style={{ width: 22 }}>
                  <div style={{ minHeight: playerRowH }} className={`flex items-center justify-center text-[11px] font-mono font-bold border-b border-border-strong/50 ${t1Won ? "bg-gold/10" : ""} ${s.t1 > s.t2 ? "text-foreground" : "text-muted-foreground"}`}>
                    {s.t1}
                  </div>
                  <div style={{ minHeight: playerRowH }} className={`flex items-center justify-center text-[11px] font-mono font-bold ${t2Won ? "bg-gold/10" : ""} ${s.t2 > s.t1 ? "text-foreground" : "text-muted-foreground"}`}>
                    {s.t2}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
