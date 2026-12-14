import { Trophy } from "lucide-react";
import { getCourtColor, cn } from "@/lib/utils";
import { matchOutcome } from "@/lib/matchView";
import type { PublishedSeeds } from "@/lib/seeding";
import {
  MATCH_H,
  MATCH_W,
  isPlaceholderLabel,
} from "../bracketLayout";
import { friendlySlotLabel } from "@/lib/repechageBracket";
import { formatDate, formatTime } from "@/lib/dates";
import type { BracketMatch } from "./types";
import { sideSeeds, SeedTag, CAT_BOX_COLORS_DARK } from "./bracketVisualHelpers";

export interface MatchCardProps {
  match: BracketMatch;
  x: number;
  y: number;
  isHighlighted: boolean;
  enablePathHighlight: boolean;
  selectedPlayer: string | null;
  onHide: () => void;
  onPlayerClick?: (name: string) => void;
  playerRowH: number;
  category?: string;
  seeds?: PublishedSeeds | null;
}

export function MatchCard({ match: m, x, y, isHighlighted, enablePathHighlight, selectedPlayer, onHide, onPlayerClick, playerRowH, category, seeds }: MatchCardProps) {
  // Shared status rules (WP6): walkovers are decided, live never shows a winner.
  const outcome = matchOutcome(m);
  const isCompleted = outcome.decided;
  const isLive = outcome.state === "live";
  const t1 = m.team1_label ?? "TBD";
  const t2 = m.team2_label ?? "TBD";
  const t1Clickable = !!onPlayerClick && !isPlaceholderLabel(t1);
  const t2Clickable = !!onPlayerClick && !isPlaceholderLabel(t2);
  const [s1, s2] = sideSeeds(m, seeds);
  const t1Won = outcome.t1Won;
  const t2Won = outcome.t2Won;
  
  const isT1Selected = selectedPlayer && t1.trim().toLowerCase() === selectedPlayer.trim().toLowerCase();
  const isT2Selected = selectedPlayer && t2.trim().toLowerCase() === selectedPlayer.trim().toLowerCase();
  
  const opacity = enablePathHighlight && selectedPlayer && !isHighlighted ? 0.3 : 1;
  
  const sets = outcome.games.length ? outcome.games.map((g) => ({ t1: g.side1, t2: g.side2 })) : null;

  return (
    <div
      className={`absolute flex flex-col justify-center transition-opacity duration-300 ${isHighlighted ? 'z-10' : 'z-0'}`}
      style={{
        left: x,
        top: y,
        width: MATCH_W,
        height: MATCH_H,
        opacity
      }}
    >
      <div className={cn("flex flex-col border rounded overflow-hidden", 
        CAT_BOX_COLORS_DARK[category || ""] || "bg-card border-border",
        isHighlighted ? 'border-primary ring-2 ring-primary/20 shadow-lg shadow-primary/10' : 'shadow-md'
      )}>
        {/* Match header */}
        <div className={`flex justify-between items-center px-2 py-1 text-[10px] font-black uppercase 
tracking-widest ${isCompleted ? 'bg-muted/80 text-muted-foreground' : isLive ? 'bg-warning/20 text-warning' : 
'bg-muted/50 text-muted-foreground'}`}>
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
              onClick={t1Clickable ? () => onPlayerClick!(t1) : undefined}
              style={{ minHeight: playerRowH }}
              className={`flex-1 flex items-center gap-1 px-2 border-b border-border-strong/50 ${
                isT1Selected 
                  ? "bg-primary/40 animate-pulse shadow-[inset_0_0_10px_color-mix(in_srgb,var(--primary)_50%,transparent)]" 
                  : t1Won ? "bg-gold/20" : ""
              } ${t1Clickable ? "cursor-pointer active:bg-muted-strong/50" : ""}`}
            >
              <span className={`flex-1 text-[11px] font-bold truncate leading-tight ${
                isT1Selected ? "text-foreground drop-shadow-md" : t1Won ? "text-gold" : "text-soft"
              }`} title={t1}>{friendlySlotLabel(t1)}</span>
              <SeedTag seed={s1} />
              {t1Won && <Trophy size={11} className="text-gold shrink-0" />}
            </div>
            <div
              onClick={t2Clickable ? () => onPlayerClick!(t2) : undefined}
              style={{ minHeight: playerRowH }}
              className={`flex-1 flex items-center gap-1 px-2 ${
                isT2Selected 
                  ? "bg-primary/40 animate-pulse shadow-[inset_0_0_10px_color-mix(in_srgb,var(--primary)_50%,transparent)]" 
                  : t2Won ? "bg-gold/20" : ""
              } ${t2Clickable ? "cursor-pointer active:bg-muted-strong/50" : ""}`}
            >
              <span className={`flex-1 text-[11px] font-bold truncate leading-tight ${
                isT2Selected ? "text-foreground drop-shadow-md" : t2Won ? "text-gold" : "text-soft"
              }`} title={t2}>{friendlySlotLabel(t2)}</span>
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
