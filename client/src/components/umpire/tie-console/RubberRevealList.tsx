import type { UseMutationResult } from '@tanstack/react-query';
import {
  Eye,
  CheckCircle2,
  Edit3,
  Clock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDateTime } from "@/lib/dates";
import type { ConsoleTie, ModifyingRubber, RubberComparisonItem } from './types';
import { getPlayingOrderColor } from "./playingOrderColors";

/** Side-by-side lineups per rubber, with per-rubber reveal and emergency replace. */
export function RubberRevealList({
  tie,
  sortedRubbers,
  handleReveal,
  revealMutation,
  revealDeciderMutation,
  setModifyingRubber,
}: {
  tie: ConsoleTie;
  sortedRubbers: RubberComparisonItem[];
  handleReveal: (rubberOrder: number | null) => void;
  revealMutation: UseMutationResult<void, Error, number | null, unknown>;
  revealDeciderMutation: UseMutationResult<any, Error, void, unknown>;
  setModifyingRubber: React.Dispatch<React.SetStateAction<ModifyingRubber | null>>;
}) {
  return (
    <div className="space-y-4">
      {sortedRubbers.map((item) => {
        const { rubber, lineupA, lineupB, match, isRevealed, matchOrder } = item;
        const isDoubles = rubber.category.includes('D') || rubber.category.includes('Doubles');
        const revealerName = lineupA?.revealer?.full_name || match?.revealer?.full_name;
        const revealTimestamp = lineupA?.revealed_at || match?.revealed_at;

        return (
          <div 
            key={rubber.order}
            className={`p-4 rounded-2xl border transition-all ${
              isRevealed 
                ? 'bg-success/5 border-success/40' 
                : 'bg-muted/40 border-border'
            }`}
          >
            {/* Rubber Title bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-lg bg-muted-strong font-mono font-black text-xs">
                  Match #{matchOrder}
                </span>
                <span className="font-black text-sm text-primary">{rubber.label}</span>
                <span className="text-[10px] uppercase font-bold text-muted-foreground px-2 py-0.5 rounded bg-card border border-border">
                  {rubber.category}
                </span>

                {(rubber.is_decider_tiebreaker || match?.is_decider_tiebreaker) && (
                  <span className="text-[10px] uppercase font-black text-gold bg-gold/20 px-2 py-0.5 rounded-full border border-gold/40">
                    Golden Decider
                  </span>
                )}

                {/* Proposed order summary */}
                <div className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono ml-2">
                  <span className="text-muted-foreground">Proposed:</span>
                  {(() => {
                    const colorA = getPlayingOrderColor(item.orderA);
                    const colorB = getPlayingOrderColor(item.orderB);
                    return (
                      <>
                        <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border ${colorA.bg} ${colorA.text} ${colorA.border}`}>
                          {tie.team_a?.short_name || 'A'} #{item.orderA}
                        </span>
                        <span className="text-muted-foreground">/</span>
                        <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border ${colorB.bg} ${colorB.text} ${colorB.border}`}>
                          {tie.team_b?.short_name || 'B'} #{item.orderB}
                        </span>
                      </>
                    );
                  })()}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isRevealed ? (
                  <span className="text-xs font-black text-success bg-success/20 px-2.5 py-1 rounded-full flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Revealed
                  </span>
                ) : (rubber.is_decider_tiebreaker || match?.is_decider_tiebreaker) ? (
                  (lineupA && lineupB) ? (
                    <Button
                      size="sm"
                      onClick={() => revealDeciderMutation.mutate()}
                      disabled={revealDeciderMutation.isPending}
                      className="rounded-lg text-xs font-black flex items-center gap-1 h-7 px-3 bg-warning hover:bg-warning/90 text-warning-foreground shadow-sm transition"
                    >
                      <Eye className="w-3.5 h-3.5" /> Reveal Decider Rubber
                    </Button>
                  ) : (
                    <span className="text-[11px] font-bold text-warning bg-warning/15 px-2.5 py-1 rounded-lg">
                      Awaiting Captains Lineup
                    </span>
                  )
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleReveal(rubber.order)}
                    disabled={revealMutation.isPending}
                    className="rounded-lg text-xs font-bold flex items-center gap-1 h-7 px-3 bg-card hover:bg-primary hover:text-primary-foreground transition"
                  >
                    <Eye className="w-3.5 h-3.5" /> Reveal Rubber #{rubber.order}
                  </Button>
                )}
              </div>
            </div>

            {/* Grid: Side A vs Side B (Officials can see both sides!) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* Team A */}
              <div className="p-3 bg-card rounded-xl border border-border space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-muted-foreground">{tie.team_a?.name || "Team A"}</span>
                  {(() => {
                    const colorA = getPlayingOrderColor(item.orderA);
                    return (
                      <span className={`text-[10px] font-mono font-black px-2 py-0.5 rounded-md border ${colorA.bg} ${colorA.text} ${colorA.border}`}>
                        Proposed #{item.orderA}
                      </span>
                    );
                  })()}
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between items-center text-sm font-bold">
                    <span>{lineupA?.player1?.full_name || "Unassigned"}</span>
                    {lineupA?.player1 && (
                      <button
                        type="button"
                        onClick={() => setModifyingRubber({ rubber, side: 'A', pos: 1 })}
                        className="text-[10px] text-danger hover:underline font-bold flex items-center gap-0.5"
                      >
                        <Edit3 className="w-3 h-3" /> Emergency Replace
                      </button>
                    )}
                  </div>
                  {isDoubles && (
                    <div className="flex justify-between items-center text-sm font-bold">
                      <span>{lineupA?.player2?.full_name || "Unassigned"}</span>
                      {lineupA?.player2 && (
                        <button
                          type="button"
                          onClick={() => setModifyingRubber({ rubber, side: 'A', pos: 2 })}
                          className="text-[10px] text-danger hover:underline font-bold flex items-center gap-0.5"
                        >
                          <Edit3 className="w-3 h-3" /> Emergency Replace
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Team B */}
              <div className="p-3 bg-card rounded-xl border border-border space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-muted-foreground">{tie.team_b?.name || "Team B"}</span>
                  {(() => {
                    const colorB = getPlayingOrderColor(item.orderB);
                    return (
                      <span className={`text-[10px] font-mono font-black px-2 py-0.5 rounded-md border ${colorB.bg} ${colorB.text} ${colorB.border}`}>
                        Proposed #{item.orderB}
                      </span>
                    );
                  })()}
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between items-center text-sm font-bold">
                    <span>{lineupB?.player1?.full_name || "Unassigned"}</span>
                    {lineupB?.player1 && (
                      <button
                        type="button"
                        onClick={() => setModifyingRubber({ rubber, side: 'B', pos: 1 })}
                        className="text-[10px] text-danger hover:underline font-bold flex items-center gap-0.5"
                      >
                        <Edit3 className="w-3 h-3" /> Emergency Replace
                      </button>
                    )}
                  </div>
                  {isDoubles && (
                    <div className="flex justify-between items-center text-sm font-bold">
                      <span>{lineupB?.player2?.full_name || "Unassigned"}</span>
                      {lineupB?.player2 && (
                        <button
                          type="button"
                          onClick={() => setModifyingRubber({ rubber, side: 'B', pos: 2 })}
                          className="text-[10px] text-danger hover:underline font-bold flex items-center gap-0.5"
                        >
                          <Edit3 className="w-3 h-3" /> Emergency Replace
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

            </div>

            {/* Revealer Metadata footer */}
            {isRevealed && (revealerName || revealTimestamp) && (
              <div className="mt-2.5 pt-2 border-t border-border text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                <span>
                  Revealed by Official <strong className="text-soft">{revealerName || "Referee / Umpire"}</strong>
                  {revealTimestamp && ` at ${formatDateTime(revealTimestamp, { year: "never" })}`}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
