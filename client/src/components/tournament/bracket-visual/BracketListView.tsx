import type { PublishedSeeds } from "@/lib/seeding";
import type { computeBracketLayout } from "../bracketLayout";
import { sideSeeds, SeedTag, CAT_BOX_COLORS_DARK } from "./bracketVisualHelpers";
import { Trophy, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { matchOutcome } from "@/lib/matchView";
import { cssVar } from "@/lib/themeColors";
import { friendlySlotLabel } from "@/lib/repechageBracket";

interface BracketListViewProps {
  roundData: ReturnType<typeof computeBracketLayout>["roundData"];
  seeds?: PublishedSeeds | null;
  category: string;
  isMobile: boolean;
}

/** The "List" view mode: every round's matches as cards in a grid. */
export function BracketListView({ roundData, seeds, category, isMobile }: BracketListViewProps) {
  return (
    <div className="p-4 space-y-8 overflow-y-auto w-full" style={{ maxHeight: isMobile ? "60vh" : "75vh", background: cssVar("background") }}>
      {roundData.map(({ ri, label, round, positions }) => (
        <div key={ri} className="space-y-4">
          <div className="flex items-center gap-2 border-b border-border pb-2">
            <h3 className="text-sm font-black uppercase tracking-widest text-info">{label}</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {positions.map(({ match: m }) => {
              // Shared status rules (WP6): walkovers are decided, live never shows a winner.
              const outcome = matchOutcome(m);
              const isCompleted = outcome.decided;
              const isLive = outcome.state === "live";
              const t1 = m.team1_label ?? "TBD";
              const t2 = m.team2_label ?? "TBD";
              const [s1, s2] = sideSeeds(m, seeds);
              const t1Won = outcome.t1Won;
              const t2Won = outcome.t2Won;

              return (
                <div key={m.id} className={cn(
                  "rounded-xl overflow-hidden shadow-sm flex flex-col transition-colors border",
                  CAT_BOX_COLORS_DARK[category || ""] || "bg-card border-border hover:border-border-strong"
                )}>
                  <div className="flex justify-between items-center px-3 py-1.5 bg-background/50 border-b border-border/50 text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                    <span>{m.match_code}</span>
                    {m.court_number && <span>Court {m.court_number}</span>}
                  </div>
                  <div className="flex flex-col p-3 gap-2 flex-1 justify-center">
                    <div className={`flex justify-between items-center ${t1Won ? "text-primary font-black" : isCompleted ? "text-muted-foreground" : "text-soft"}`}>
                      <span className="truncate pr-2 text-xs flex-1">{friendlySlotLabel(t1)}</span>
                      <SeedTag seed={s1} />
                      {t1Won && <Trophy size={12} className="text-gold shrink-0 ml-1" />}
                    </div>
                    <div className={`flex justify-between items-center ${t2Won ? "text-primary font-black" : isCompleted ? "text-muted-foreground" : "text-soft"}`}>
                      <span className="truncate pr-2 text-xs flex-1">{friendlySlotLabel(t2)}</span>
                      <SeedTag seed={s2} />
                      {t2Won && <Trophy size={12} className="text-gold shrink-0 ml-1" />}
                    </div>
                  </div>
                  {(m.score || isLive || isCompleted || outcome.state === "cancelled") && (
                    <div className="px-3 py-2 bg-background/30 border-t border-border/50 flex justify-between items-center text-[10px] font-bold uppercase tracking-wider">
                      {isLive ? (
                        <span className="text-warning animate-pulse flex items-center gap-1"><Play size={10} /> Live Match</span>
                      ) : (
                        <span className="text-muted-foreground">{outcome.statusLabel}{m.score ? ` · ${m.score}` : ""}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
