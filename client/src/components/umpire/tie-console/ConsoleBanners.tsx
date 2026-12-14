import type { UseMutationResult } from '@tanstack/react-query';
import type { ValidationSummary } from '@/lib/teamLineupRules';
import {
  Eye,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  ArrowUpDown,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClickableTeamName } from '@/contexts/TeamModalContext';
import type { ConsoleTie, ConsoleTournament } from "./types";

/** Tie code, state, team names and the console's global controls. */
export function ConsoleHeader({
  tie,
  tournament,
  isBothCaptainsLocked,
  isEditingPlayingOrder,
  setIsEditingPlayingOrder,
  setShowAddDeciderModal,
  handleReveal,
  revealMutation,
}: {
  tie: ConsoleTie;
  tournament: ConsoleTournament | null | undefined;
  isBothCaptainsLocked: boolean;
  isEditingPlayingOrder: boolean;
  setIsEditingPlayingOrder: React.Dispatch<React.SetStateAction<boolean>>;
  setShowAddDeciderModal: React.Dispatch<React.SetStateAction<boolean>>;
  handleReveal: (rubberOrder: number | null) => void;
  revealMutation: UseMutationResult<void, Error, number | null, unknown>;
}) {
  return (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border pb-4">
      <div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-primary/10 text-primary uppercase">
            {tie.stage || 'FIXTURE'} · {tie.tie_code}
          </span>
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
            tie.state === 'IN_PROGRESS' 
              ? 'bg-success/20 text-success'
              : isBothCaptainsLocked
                ? 'bg-warning/20 text-warning'
                : 'bg-muted text-soft'
          }`}>
            {isBothCaptainsLocked && tie.state !== 'IN_PROGRESS' ? 'Awaiting Official Reveal' : tie.state}
          </span>
        </div>
        <h2 className="text-xl font-black text-foreground mt-1 flex items-center gap-2 flex-wrap">
          <ClickableTeamName 
            team={{ id: tie.team_a_id, name: tie.team_a?.name || "Team A", short_name: tie.team_a?.short_name, tournament_id: tournament?.id }} 
            className="text-xl font-black"
          />
          <span className="text-muted-foreground font-normal text-sm">vs</span>
          <ClickableTeamName 
            team={{ id: tie.team_b_id, name: tie.team_b?.name || "Team B", short_name: tie.team_b?.short_name, tournament_id: tournament?.id }} 
            className="text-xl font-black"
          />
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Review secret lineups, compare proposed playing orders, arbitrate differences, and reveal rubbers.
        </p>
      </div>

      {/* Global Controls */}
      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
        <Button
          onClick={() => setShowAddDeciderModal(true)}
          variant="outline"
          size="sm"
          className="rounded-xl font-bold text-xs flex items-center gap-1.5 border-warning/40 text-warning hover:bg-warning/10"
        >
          <ShieldAlert className="w-3.5 h-3.5 text-warning" />
          + Add Tiebreaker Decider (XD2/MS2)
        </Button>

        <Button
          onClick={() => setIsEditingPlayingOrder(prev => !prev)}
          variant="outline"
          size="sm"
          className="rounded-xl font-bold text-xs flex items-center gap-1.5"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          {isEditingPlayingOrder ? "Close Order Editor" : "Arbitrate Playing Order"}
        </Button>

        <Button
          onClick={() => handleReveal(null)}
          disabled={revealMutation.isPending}
          className="rounded-xl font-bold bg-primary hover:bg-primary/90 text-primary-foreground text-xs flex items-center gap-1.5"
        >
          <Eye className="w-4 h-4" /> Reveal All Rubbers
        </Button>
      </div>
    </div>
  );
}

/** Which captains have locked their lineups; offers Reveal All once both have. */
export function LineupStatusBanner({
  tie,
  handleReveal,
  revealMutation,
}: {
  tie: ConsoleTie;
  handleReveal: (rubberOrder: number | null) => void;
  revealMutation: UseMutationResult<void, Error, number | null, unknown>;
}) {
  return (!tie.lineup_locked_a || !tie.lineup_locked_b) ? (
    <div className="p-4 rounded-2xl border bg-warning/10 border-warning/35 text-warning">
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
        <div>
          <h4 className="font-black text-sm">
            {!tie.lineup_locked_a && !tie.lineup_locked_b
              ? "Lineup Submission Pending: Both Teams Are Yet to Submit Their Lineup"
              : !tie.lineup_locked_a
                ? `Lineup Submission Pending: ${tie.team_a?.name || "Team A"} Is Yet to Submit Their Lineup`
                : `Lineup Submission Pending: ${tie.team_b?.name || "Team B"} Is Yet to Submit Their Lineup`
            }
          </h4>
          <p className="text-xs opacity-85 mt-1">
            {!tie.lineup_locked_a && !tie.lineup_locked_b
              ? `Neither ${tie.team_a?.name || "Team A"} nor ${tie.team_b?.name || "Team B"} has locked their secret lineup yet. Match official can preview draft entries below, but both captains must lock before official court play.`
              : !tie.lineup_locked_a
                ? `${tie.team_b?.name || "Team B"} has locked their secret lineup. Waiting for ${tie.team_a?.name || "Team A"} captain to lock.`
                : `${tie.team_a?.name || "Team A"} has locked their secret lineup. Waiting for ${tie.team_b?.name || "Team B"} captain to lock.`
            }
          </p>
        </div>
      </div>
    </div>
  ) : (
    <div className="p-3.5 rounded-2xl border bg-success/10 border-success/35 text-success flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <CheckCircle2 className="w-5 h-5 text-success shrink-0" />
        <div>
          <h4 className="font-black text-sm">Both Teams Have Locked Their Lineups</h4>
          <p className="text-xs opacity-80 mt-0.5">Secret rosters are locked by both captains. Ready for official arbitration and reveal.</p>
        </div>
      </div>
      <Button
        size="sm"
        onClick={() => handleReveal(null)}
        disabled={revealMutation.isPending}
        className="rounded-xl font-black text-xs bg-primary hover:bg-primary/90 text-primary-foreground shrink-0 shadow-sm"
      >
        <Eye className="w-3.5 h-3.5 mr-1" /> Reveal All Rubbers
      </Button>
    </div>
  );
}

/** Lineup rule violations per team, shown to the official before reveal. */
export function RuleViolationsBanner({
  tie,
  totalRuleViolations,
  validationA,
  validationB,
}: {
  tie: ConsoleTie;
  totalRuleViolations: number;
  validationA: ValidationSummary;
  validationB: ValidationSummary;
}) {
  return (
    <div className="p-4 rounded-2xl border bg-danger/10 border-danger/35 text-danger">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-danger shrink-0 mt-0.5" />
        <div className="space-y-1.5 flex-1">
          <h4 className="font-black text-sm">
            Lineup Rule Violations Detected ({totalRuleViolations})
          </h4>
          <p className="text-xs opacity-90">
            Captain submissions conflict with tournament repetition or category rules. As an official, you may require the captain to revise or use Emergency Replace before revealing.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-xs">
            {validationA.errors.length > 0 && (
              <div className="p-2.5 rounded-xl bg-card/60 border border-danger/25">
                <span className="font-black text-danger block mb-1">
                  {tie.team_a?.name || "Team A"}:
                </span>
                <ul className="list-disc list-inside space-y-0.5 opacity-90">
                  {validationA.errors.map((e, idx) => (
                    <li key={idx}>{e.message}</li>
                  ))}
                </ul>
              </div>
            )}
            {validationB.errors.length > 0 && (
              <div className="p-2.5 rounded-xl bg-card/60 border border-danger/25">
                <span className="font-black text-danger block mb-1">
                  {tie.team_b?.name || "Team B"}:
                </span>
                <ul className="list-disc list-inside space-y-0.5 opacity-90">
                  {validationB.errors.map((e, idx) => (
                    <li key={idx}>{e.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Whether the two captains proposed the same rubber order. */
export function PlayingOrderBanner({
  tie,
  hasOrderDiscrepancy,
  setIsEditingPlayingOrder,
}: {
  tie: ConsoleTie;
  hasOrderDiscrepancy: boolean;
  setIsEditingPlayingOrder: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  return (
    <div className={`p-4 rounded-2xl border transition-all ${
      hasOrderDiscrepancy
        ? 'bg-warning/10 border-warning/35 text-warning'
        : 'bg-success/10 border-success/35 text-success'
    }`}>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          {hasOrderDiscrepancy ? (
            <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
          )}
          <div>
            <h4 className="font-black text-sm">
              {hasOrderDiscrepancy ? "Playing Order Difference Detected Between Teams" : "Playing Order Agreed by Both Teams"}
            </h4>
            <p className="text-xs opacity-80 mt-0.5">
              {hasOrderDiscrepancy
                ? `${tie.team_a?.name || "Team A"} and ${tie.team_b?.name || "Team B"} proposed differing rubber orders. The referee/umpire has authority to finalize the sequence.`
                : `Both captains proposed matching sequences for all rubbers. Match official may confirm or adjust.`
              }
            </p>
          </div>
        </div>

        <Button
          size="sm"
          variant={hasOrderDiscrepancy ? "default" : "outline"}
          onClick={() => setIsEditingPlayingOrder(true)}
          className="rounded-xl font-bold text-xs shrink-0"
        >
          {hasOrderDiscrepancy ? "Resolve & Set Order" : "Modify Order"}
        </Button>
      </div>
    </div>
  );
}
