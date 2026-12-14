import type { TieLineupAuditWithNames, TieRubberRow } from '@/types/teamTie';
import {
  Clock,
  Lock,
  AlertTriangle,
} from 'lucide-react';
import { Link } from 'wouter';
import { MatchSideRow, MatchStatusBadge, MatchTimes, scoreSummary } from '@/components/match/MatchPrimitives';
import { matchPath } from '@/lib/tournamentRoutes';
import { formatDate, formatTime } from "@/lib/dates";
import { rubberView } from './rubberView';

/** One rubber in a tie's official playing order: lineup, scores, reveal and substitution notices. */
export function RubberCard({
  rubber,
  index,
  tournamentId,
  tieAudits,
}: {
  rubber: TieRubberRow;
  index: number;
  tournamentId: string;
  tieAudits: TieLineupAuditWithNames[];
}) {
  const isRevealed = !!rubber.revealed_at || (!!rubber.player1_id && !!rubber.player2_id);
  const playingSeq = rubber.playing_order || index + 1;
  const view = rubberView(rubber, isRevealed, tournamentId);
  const summary = scoreSummary(view);

  // Check for emergency substitution audits for this rubber
  const rubberSubAudits = tieAudits.filter((a) => 
    a.action_type === 'PLAYER_SUBSTITUTED' && a.rubber_order === rubber.rubber_order
  );

  return (
    <div 
      key={rubber.id}
      className={`p-3.5 rounded-2xl border transition-all ${
        isRevealed 
          ? 'bg-muted/20 border-border'
          : 'bg-muted/10 border-dashed border-border opacity-90'
      }`}
    >
      {/* Rubber Header */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className="w-6 h-6 rounded-lg bg-primary/10 text-primary font-mono font-black text-xs flex items-center justify-center">
            #{playingSeq}
          </span>
          <span className="font-black text-xs text-soft break-words">
            {rubber.rubber_label || rubber.match_code}
          </span>
          <span className="text-[10px] font-bold text-muted-foreground uppercase px-1.5 py-0.5 rounded bg-card border border-border">
            {rubber.category}
          </span>
          {rubber.is_decider_tiebreaker && (
            <span className="text-[10px] font-black uppercase text-gold bg-gold/20 px-2 py-0.5 rounded-full border border-gold/40">
              Golden Decider
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <MatchStatusBadge view={view} />
        </div>
      </div>

      {/* Head-to-Head Lineup + per-game scores (shared primitives) */}
      {isRevealed ? (
        <div className="bg-card px-3 py-1 rounded-xl border border-border divide-y divide-border text-xs">
          <MatchSideRow side={view.sides[0]} index={0} view={view} />
          <MatchSideRow side={view.sides[1]} index={1} view={view} />
        </div>
      ) : (
        <div className="py-2.5 px-3 rounded-xl bg-muted/30 text-xs text-muted-foreground font-medium flex items-center justify-center gap-2">
          <Lock className="w-3.5 h-3.5 text-muted-foreground" />
          <span>Secret Lineup · Awaiting official reveal by referee/organizer</span>
        </div>
      )}
      {summary && <p className="sr-only">Score: {summary}</p>}

      {/* Raw score text only when it is not a list of games */}
      {view.scoreText && (
        <div className="mt-1.5 text-center text-xs font-mono font-black text-primary">
          {view.scoreText}
        </div>
      )}

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3">
        <MatchTimes view={view} compact />
        <Link
          href={matchPath(view.tournamentId, view.id)}
          className="ml-auto inline-flex items-center min-h-[44px] px-2 text-xs font-black text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
        >
          Match details →
        </Link>
      </div>

      {/* Reveal Metadata */}
      {isRevealed && (rubber.revealer?.full_name || rubber.revealed_at) && (
        <div className="mt-2 text-[10px] text-muted-foreground flex items-center gap-1.5 pt-1.5 border-t border-border">
          <Clock className="w-3 h-3 text-muted-foreground" />
          <span>
            Revealed by Official <strong className="text-soft">{rubber.revealer?.full_name || "Match Official"}</strong>
            {rubber.revealed_at && ` at ${formatTime(rubber.revealed_at)}, ${formatDate(rubber.revealed_at, { year: "never" })}`}
          </span>
        </div>
      )}

      {/* Emergency Substitution Notices */}
      {rubberSubAudits.map((sub) => (
        <div 
          key={sub.id} 
          className="mt-2 p-2 rounded-xl bg-warning/10 border border-warning/25 text-[11px] text-warning flex items-start gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" />
          <div className="leading-tight">
            <strong>Emergency Substitution:</strong> {sub.orig_player?.full_name || "Original Player"} was replaced by <strong className="text-warning">{sub.repl_player?.full_name || "Substitute"}</strong>.
            <div className="text-[10px] opacity-80 mt-0.5">
              ✓ Both captains agreed · Authorized by {sub.referee?.full_name || "Match Official"}{sub.reason ? ` (${sub.reason})` : ""}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
