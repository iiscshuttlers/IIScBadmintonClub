import type { Dispatch, SetStateAction } from 'react';
import type { TieRubberRow, TieWithTeamsAndMatches } from '@/types/teamTie';
import {
  X,
  Swords,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TeamLogo } from '@/components/events/TeamLogo';
import { MatchSideRow, MatchStatusBadge, scoreSummary } from '@/components/match/MatchPrimitives';
import { rubberView } from './rubberView';

/** Rubber-by-rubber score breakdown popup for one tie. */
export function ScoreBreakdownModal({
  scoreDetailTie,
  allRubberMatches,
  tournamentId,
  setScoreDetailTie,
  setActiveVisualTie,
}: {
  scoreDetailTie: TieWithTeamsAndMatches;
  allRubberMatches: TieRubberRow[];
  tournamentId: string;
  setScoreDetailTie: Dispatch<SetStateAction<TieWithTeamsAndMatches | null>>;
  setActiveVisualTie: Dispatch<SetStateAction<TieWithTeamsAndMatches | null>>;
}) {
  const tie = scoreDetailTie;
  const rubbers = allRubberMatches
    .filter((m) => m.tie_id === tie.id)
    .sort((a, b) => {
      const orderA = a.playing_order ?? a.rubber_order ?? 99;
      const orderB = b.playing_order ?? b.rubber_order ?? 99;
      return orderA - orderB;
    });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-media/80 backdrop-blur-md animate-in fade-in overflow-hidden">
      <div className="bg-card w-full max-w-lg max-h-[88vh] flex flex-col rounded-3xl border border-border shadow-2xl overflow-hidden">
        {/* Header with team names / logos / aggregate score */}
        <div className="p-4 sm:p-5 border-b border-border shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-black text-[11px] px-2 py-0.5 rounded-lg bg-primary text-primary-foreground">
              {tie.tie_code}
            </span>
            <button
              type="button"
              onClick={() => setScoreDetailTie(null)}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-soft hover:bg-muted cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="flex items-center justify-end gap-2 min-w-0 text-right">
              <span className="font-black text-xs sm:text-sm text-foreground break-words min-w-0">{tie.team_a?.name || "Team A"}</span>
              <TeamLogo name={tie.team_a?.name || "Team A"} shortName={tie.team_a?.short_name} logoUrl={tie.team_a?.logo_url} size="sm" />
            </div>
            <div className="px-2.5 py-1 rounded-xl bg-muted flex items-center gap-1.5 shrink-0">
              <span className="font-mono text-lg font-black text-foreground leading-none">{tie.score_team_a ?? 0}</span>
              <span className="text-muted-foreground font-bold leading-none">-</span>
              <span className="font-mono text-lg font-black text-foreground leading-none">{tie.score_team_b ?? 0}</span>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <TeamLogo name={tie.team_b?.name || "Team B"} shortName={tie.team_b?.short_name} logoUrl={tie.team_b?.logo_url} size="sm" />
              <span className="font-black text-xs sm:text-sm text-foreground break-words min-w-0">{tie.team_b?.name || "Team B"}</span>
            </div>
          </div>
        </div>

        {/* Rubbers list */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-2.5">
          <div className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
            Individual Rubbers ({rubbers.length})
          </div>
          {rubbers.length === 0 ? (
            <div className="text-center py-8 text-xs text-muted-foreground font-medium">No rubbers scheduled yet.</div>
          ) : (
            rubbers.map((rubber, index: number) => {
              const isRevealed = !!rubber.revealed_at || (!!rubber.player1_id && !!rubber.player2_id);
              const playingSeq = rubber.playing_order || index + 1;
              const view = rubberView(rubber, isRevealed, tournamentId);
              const summary = scoreSummary(view);
              return (
                <div key={rubber.id} className="p-2.5 rounded-xl border border-border bg-muted/30">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-5 h-5 rounded-md bg-primary/10 text-primary font-mono font-black text-[10px] flex items-center justify-center shrink-0">#{playingSeq}</span>
                      <span className="text-[10px] font-bold text-muted-foreground uppercase px-1.5 py-0.5 rounded bg-card border border-border shrink-0">{rubber.category}</span>
                    </div>
                    <MatchStatusBadge view={view} />
                  </div>
                  <div className="divide-y divide-border text-xs">
                    <MatchSideRow side={view.sides[0]} index={0} view={view} />
                    <MatchSideRow side={view.sides[1]} index={1} view={view} />
                  </div>
                  {summary && <p className="sr-only">Score: {summary}</p>}
                  {view.scoreText && (
                    <div className="mt-1 text-center font-mono text-xs font-black text-primary">{view.scoreText}</div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer: open full details */}
        <div className="p-3 sm:p-4 border-t border-border shrink-0">
          <Button
            onClick={() => { setActiveVisualTie(tie); setScoreDetailTie(null); }}
            className="w-full rounded-xl font-black text-xs h-11 bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Swords className="w-3.5 h-3.5" /> Open Full Tie Details
          </Button>
        </div>
      </div>
    </div>
  );
}
