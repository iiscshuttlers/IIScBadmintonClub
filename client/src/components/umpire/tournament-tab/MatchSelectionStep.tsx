import type { HistoryStep } from "@/hooks/useHistoryStep";
import {
  Loader2,
  MapPin,
  Clock,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Trash2,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { getCourtColor, cn } from "@/lib/utils";
import { formatTime } from "@/lib/dates";
import { deleteTournamentMatches } from "@/services/tournamentService";
import {
  hasByeSide,
  orderRoundNames,
  type UmpireNav,
} from "../umpireTournamentLogic";
import { isByeLabel } from "@/lib/umpire/umpireStateLogic";
import { friendlySlotLabel } from "@/lib/slotLabel";
import type { TournamentMatchForUmpire } from "./types";
import { CAT_LABELS, CAT_COLORS, DEFAULT_COLORS, CAT_BOX_COLORS_DARK } from "./constants";

/** Step 2: the chosen category's matches, grouped into collapsible rounds. */
export function MatchSelectionStep({
  selectedCategory,
  matchesForCategory,
  stepBack,
  collapsedRounds,
  setCollapsedRounds,
  isAdmin,
  setAllMatches,
  deleteThirdPlaceMatch,
  deletingMatchId,
  lastSelectedRef,
  goTo,
  nav,
}: {
  selectedCategory: string;
  matchesForCategory: TournamentMatchForUmpire[];
  stepBack: () => boolean;
  collapsedRounds: Record<string, boolean>;
  setCollapsedRounds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  isAdmin: boolean;
  setAllMatches: React.Dispatch<React.SetStateAction<TournamentMatchForUmpire[]>>;
  deleteThirdPlaceMatch: (m: TournamentMatchForUmpire) => Promise<void>;
  deletingMatchId: string | null;
  lastSelectedRef: React.MutableRefObject<TournamentMatchForUmpire | null>;
  goTo: HistoryStep<UmpireNav>["go"];
  nav: UmpireNav;
}) {
  const colors = CAT_COLORS[selectedCategory] ?? DEFAULT_COLORS;

  // Group by round, sorted descending (Final first, then SF, QF, etc.)
  const rounds = orderRoundNames(matchesForCategory);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button
          onClick={() => stepBack()}
          className="p-2 rounded-xl bg-muted border border-border-strong hover:border-border-strong/90 transition text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className={`px-3 py-1.5 rounded-xl font-black text-sm border ${colors.active}`}>{selectedCategory}</div>
        <span className="text-muted-foreground text-sm">{CAT_LABELS[selectedCategory] ?? selectedCategory}</span>
        <button
          onClick={() => {
            const allCollapsed = rounds.every(r => collapsedRounds[r] ?? true);
            const next: Record<string, boolean> = {};
            rounds.forEach(r => { next[r] = !allCollapsed; });
            setCollapsedRounds(prev => ({ ...prev, ...next }));
          }}
          className="ml-auto p-1.5 rounded-lg bg-muted border border-border-strong hover:border-border-strong/90 transition text-muted-foreground hover:text-foreground text-[10px] font-bold"
          title={rounds.every(r => collapsedRounds[r] ?? true) ? "Expand all" : "Collapse all"}
        >
          {rounds.every(r => collapsedRounds[r] ?? true) ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
      </div>

      <div className="space-y-4">
        {rounds.map((roundName) => {
          const roundMatches = matchesForCategory.filter((m) => m.round_name === roundName);
          // Default to true (collapsed) if not explicitly set in state
          const isCollapsed = collapsedRounds[roundName] ?? true;
          return (
            <div key={roundName}>
              <button 
                onClick={() => setCollapsedRounds(prev => ({ ...prev, [roundName]: !(prev[roundName] ?? true) }))}
                className={cn(
                  "flex items-center justify-between w-full text-left mb-3 px-4 py-2.5 rounded-xl transition-all duration-300 group shadow-sm",
                  !isCollapsed ? "bg-muted/80 border border-border-strong hover:border-border-strong/90" : "bg-muted/40 border border-transparent hover:bg-muted/60"
                )}
              >
                <div className="flex items-center gap-3">
                  <div className={cn(
                    "flex items-center justify-center w-6 h-6 rounded-md transition-colors",
                    !isCollapsed ? "bg-primary/20 text-primary" : "bg-muted-strong text-muted-foreground group-hover:text-soft group-hover:bg-faint"
                  )}>
                    {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </div>
                  <p className={cn(
                    "text-xs font-black uppercase tracking-widest transition-colors",
                    !isCollapsed ? "text-soft" : "text-muted-foreground group-hover:text-soft"
                  )}>{roundName}</p>
                </div>
                <div className="flex items-center gap-2">
                  {!isCollapsed && <span className="text-[10px] font-bold text-muted-foreground bg-card border border-border-strong px-2 py-0.5 rounded-full">{roundMatches.length}</span>}
                  {isAdmin && roundName.toLowerCase().includes('3rd') && (
                    <span
                      role="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!confirm(`Remove all ${roundMatches.length} 3rd place match(es) for ${selectedCategory}?`)) return;
                        deleteTournamentMatches(roundMatches.map(m => m.id))
                          .then(() => {
                            setAllMatches(prev => prev.filter(m => !roundMatches.some(rm => rm.id === m.id)));
                            toast.success("3rd place match(es) removed");
                          })
                          .catch((err: any) => toast.error(err.message || "Failed to delete"));
                      }}
                      className="p-1 rounded-md bg-danger/20 border border-danger/30 text-danger hover:bg-danger/20 hover:text-danger/80 transition"
                      title="Remove 3rd place match"
                    >
                      <Trash2 className="w-3 h-3" />
                    </span>
                  )}
                </div>
              </button>
              
              {!isCollapsed && (
                <div className="space-y-2">
                  {roundMatches.map((m) => {
                    const isLive = m.status === "in_progress";
                    const isDoubles = m.category.includes('D') || m.category.includes('Doubles');
                    const isBye = hasByeSide(m);
                    const hasLabels = m.team1_label && m.team2_label && m.team1_label !== "TBD" && m.team2_label !== "TBD";
                    const noPlayers = !isBye && !hasLabels;

                    return (
                      <button
                        key={m.id}
                        disabled={noPlayers}
                        onClick={() => { lastSelectedRef.current = m; goTo({ step: "confirm", category: nav.category, matchId: m.id }); }}
                        className={cn(
                          "relative w-full p-4 sm:p-5 rounded-2xl border text-left transition-all duration-300 group overflow-hidden shadow-sm",
                          isLive
                            ? "bg-gradient-to-br from-warning/15 to-card border-warning/50 hover:border-warning hover:shadow-warning/20 hover:-translate-y-1"
                            : noPlayers
                              ? "bg-muted/40 border-border/50 opacity-60 cursor-not-allowed"
                              : `${CAT_BOX_COLORS_DARK[m.category] || "bg-gradient-to-br from-muted to-card border-border-strong hover:border-primary/50 hover:shadow-primary/20"} hover:shadow-lg hover:-translate-y-1`
                        )}
                      >
                        {!noPlayers && !isLive && (
                          <div className="absolute inset-0 bg-gradient-to-r from-primary/0 via-primary/5 to-primary/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                        )}
                        {isLive && (
                          <div className="absolute inset-0 bg-gradient-to-r from-warning/0 via-warning/10 to-warning/0 opacity-50 group-hover:opacity-100 transition-opacity duration-500 animate-pulse pointer-events-none" />
                        )}

                        <div className="relative flex flex-col gap-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-black text-muted-foreground uppercase tracking-wider bg-background/50 px-2 py-1 rounded-md border border-border">
                                {m.match_code}
                              </span>
                              {isLive && (
                                <span className="text-[10px] font-black text-warning flex items-center gap-1.5 bg-warning/20 px-2 py-1 rounded-md border border-warning/30">
                                  <div className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse"></div>LIVE
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              {isAdmin && m.match_code.includes("3RD") && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); deleteThirdPlaceMatch(m); }}
                                  disabled={deletingMatchId === m.id}
                                  className="p-1 rounded-md bg-danger/20 border border-danger/30 text-danger hover:bg-danger/20 hover:text-danger/80 transition"
                                  title="Remove 3rd place match"
                                >
                                  {deletingMatchId === m.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                                </button>
                              )}
                              {m.court_number && (
                                <span className={cn("flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-md bg-background/50 border border-border", getCourtColor(m.court_number))}>
                                  <MapPin className="w-3 h-3" /> C{m.court_number}
                                </span>
                              )}
                              {m.scheduled_at && (
                                <span className="flex items-center gap-1 text-[10px] font-medium text-soft px-2 py-1 rounded-md bg-background/50 border border-border">
                                  <Clock className="w-3 h-3 text-primary" />
                                  {formatTime(m.scheduled_at)}
                                </span>
                              )}
                            </div>
                          </div>

                          {(() => {
                            const w = m.winner_side;
                            const t1Won = w === 1 || isByeLabel(m.team2_label);
                            const t2Won = w === 2 || isByeLabel(m.team1_label);
                            return (
                              <>
                                <div className="flex items-center justify-between gap-2 sm:gap-4 mt-1">
                                  <div className="flex-1 min-w-0">
                                    <span className={cn(
                                      "font-bold text-sm sm:text-base block truncate transition-colors",
                                      t1Won ? "text-success" : t2Won ? "text-muted-foreground" : "text-foreground group-hover:text-primary"
                                    )}>
                                      {t1Won && <CheckCircle2 className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />}
                                      {friendlySlotLabel(m.team1_label ?? "TBD")}
                                    </span>
                                  </div>
                                  <div className="shrink-0 flex flex-col items-center justify-center px-2 sm:px-3">
                                    <div className={cn(
                                      "border text-[10px] font-black px-2 sm:px-3 py-1 rounded-full shadow-inner ring-1 ring-foreground/5",
                                      isLive ? "bg-warning/25 border-warning/80 text-warning" : "bg-background/80 border-border-strong/80 text-live"
                                    )}>
                                      VS
                                    </div>
                                  </div>
                                  <div className="flex-1 min-w-0 text-right">
                                    <span className={cn(
                                      "font-bold text-sm sm:text-base block truncate transition-colors",
                                      t2Won ? "text-success" : t1Won ? "text-muted-foreground" : "text-foreground group-hover:text-primary"
                                    )}>
                                      {t2Won && <CheckCircle2 className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />}
                                      {friendlySlotLabel(m.team2_label ?? "TBD")}
                                    </span>
                                  </div>
                                </div>

                                {isBye && (
                                  <p className="text-[11px] text-success/70 text-center mt-2 italic border-t border-border/50 pt-2">
                                    Advances automatically
                                  </p>
                                )}
                                {(t1Won || t2Won) && !isBye && m.score && (
                                  <p className="text-[11px] text-success/70 text-center mt-2 border-t border-border/50 pt-2">
                                    {m.score}
                                  </p>
                                )}
                                {noPlayers && (
                                  <p className="text-[11px] text-muted-foreground text-center mt-2 italic border-t border-border/50 pt-2">
                                    Waiting for previous round results
                                  </p>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
