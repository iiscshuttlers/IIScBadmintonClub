import type { Dispatch, SetStateAction } from 'react';
import type { ClickableTeamData } from '@/contexts/TeamModalContext';
import type { TieLineupAuditWithNames, TieRubberRow, TieWithTeamsAndMatches } from '@/types/teamTie';
import type { ActiveCaptainLineup, UserTeamData } from './types';
import { RubberCard } from './RubberCard';
import {
  Clock,
  Lock,
  CheckCircle2,
  Tv2,
  Loader2,
  ChevronDown,
  ChevronUp,
  Swords,
  ShieldCheck,
  MapPin,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TeamLogo } from '@/components/events/TeamLogo';
import { StatusChip } from '@/components/tournament/StatusChip';
import { formatDate, formatTime } from "@/lib/dates";

/** One fixture card: header, lineup status and actions, scoreboard, schedule, and the rubbers when expanded. */
export function TieCard({
  tie,
  allRubberMatches,
  allAudits,
  expandedTieId,
  setExpandedTieId,
  ties,
  userTeamData,
  isAdmin,
  isTieScheduled,
  isTieLive,
  isUserOfficial,
  setActiveVisualTie,
  setActiveConsoleTie,
  setActiveCaptainLineupTie,
  overrideLoading,
  openOverrideLineup,
  tournamentId,
  openTeamModal,
  setScoreDetailTie,
}: {
  tie: TieWithTeamsAndMatches;
  allRubberMatches: TieRubberRow[];
  allAudits: TieLineupAuditWithNames[];
  expandedTieId: string | null;
  setExpandedTieId: Dispatch<SetStateAction<string | null>>;
  ties: TieWithTeamsAndMatches[];
  userTeamData: UserTeamData | undefined;
  isAdmin: boolean;
  isTieScheduled: (t: TieWithTeamsAndMatches) => boolean;
  isTieLive: (t: TieWithTeamsAndMatches) => boolean;
  isUserOfficial: boolean;
  setActiveVisualTie: Dispatch<SetStateAction<TieWithTeamsAndMatches | null>>;
  setActiveConsoleTie: Dispatch<SetStateAction<TieWithTeamsAndMatches | null>>;
  setActiveCaptainLineupTie: Dispatch<SetStateAction<ActiveCaptainLineup | null>>;
  overrideLoading: string | null;
  openOverrideLineup: (tie: TieWithTeamsAndMatches, side: 'A' | 'B') => Promise<void>;
  tournamentId: string;
  openTeamModal: (team: ClickableTeamData, initialTab?: 'roster' | 'matches') => void;
  setScoreDetailTie: Dispatch<SetStateAction<TieWithTeamsAndMatches | null>>;
}) {
  const tieMatches = allRubberMatches
    .filter((m) => m.tie_id === tie.id)
    .sort((a, b) => {
      const orderA = a.playing_order ?? a.rubber_order ?? 99;
      const orderB = b.playing_order ?? b.rubber_order ?? 99;
      return orderA - orderB;
    });

  const tieAudits = allAudits.filter((a) => a.tie_id === tie.id);
  const isExpanded = expandedTieId === tie.id || ties.length === 1 || tie.state === 'IN_PROGRESS';
  const isBothLocked = tie.lineup_locked_a && tie.lineup_locked_b;

  const isMyTeamA = userTeamData?.team?.id === tie.team_a_id;
  const isMyTeamB = userTeamData?.team?.id === tie.team_b_id;
  const isMyTeamInThisTie = isMyTeamA || isMyTeamB;
  const mySide: 'A' | 'B' = isMyTeamA ? 'A' : 'B';
  const isMySideLocked = isMyTeamA ? tie.lineup_locked_a : tie.lineup_locked_b;
  const canSubmitLineup = (userTeamData?.isCaptain || isAdmin) && isMyTeamInThisTie;
  const isScheduled = isTieScheduled(tie);
  const isLive = isTieLive(tie);

  return (
    <div 
      key={tie.id}
      className={`bg-card rounded-3xl border shadow-sm overflow-hidden transition-all duration-200 ${
        isMyTeamInThisTie
          ? "border-warning/40 ring-1 ring-warning/20"
          : "border-border hover:border-primary/40"
      }`}
    >
      {/* Tie Header Bar */}
      <div className="p-4 sm:p-5 bg-muted/40 border-b border-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          
          {/* Tie Code, Stage & Court */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-black text-xs px-2.5 py-1 rounded-xl bg-primary text-primary-foreground">
              {tie.tie_code}
            </span>
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">
              {tie.round_name || tie.stage || 'FIXTURE'}
            </span>
            {(() => {
              const court = tieMatches.find((m) => m.court_number)?.court_number;
              if (!court) return null;
              return (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/20">
                  <MapPin className="w-3 h-3 text-primary" />
                  {court.toUpperCase().startsWith('COURT') || court.toUpperCase().startsWith('C') ? court : `Court ${court}`}
                </span>
              );
            })()}
            {isLive ? (
              <StatusChip state="live" label="LIVE ON COURT" />
            ) : isBothLocked && tie.state !== 'COMPLETED' ? (
              <StatusChip state="pending" label="Awaiting Reveal" />
            ) : tie.state === 'COMPLETED' ? (
              <StatusChip state="completed" />
            ) : isScheduled ? (
              <StatusChip state="scheduled" />
            ) : (
              <StatusChip state="archived" label="UNSCHEDULED" />
            )}
          </div>

        {/* Actions for Officials & Viewers */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setActiveVisualTie(tie)}
            className="rounded-xl font-bold text-xs h-8 flex items-center gap-1.5 border-border-strong bg-muted"
          >
            <Swords className="w-3.5 h-3.5 text-primary" /> Visual Lineup
          </Button>

          {isUserOfficial && (
            <Button
              size="sm"
              onClick={() => setActiveConsoleTie(tie)}
              className="rounded-xl font-bold text-xs h-8 bg-foreground hover:bg-foreground/90 text-background flex items-center gap-1.5 shadow-xs"
            >
              <Tv2 className="w-3.5 h-3.5 text-primary" /> Official Console
            </Button>
          )}

          <button
            type="button"
            onClick={() => setExpandedTieId(expandedTieId === tie.id ? null : tie.id)}
            className="p-1.5 rounded-xl bg-muted text-muted-foreground hover:text-foreground"
            title={isExpanded ? "Collapse" : "Expand"}
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Lineup Status Alert & Action Row */}
      {(tie.state !== 'COMPLETED' || canSubmitLineup) && (
        <div className="mt-3 pt-2.5 border-t border-border/80 flex flex-col items-center justify-center gap-2 text-center">
          {/* Lineup Status Badge */}
          <div className="flex items-center justify-center gap-2">
            {tie.state === 'COMPLETED' ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-success bg-success/15 px-2.5 py-1 rounded-full border border-success/35 shadow-2xs">
                <CheckCircle2 className="w-3.5 h-3.5 text-success" /> Tie Completed
              </span>
            ) : tieMatches.length > 0 && tieMatches.some((m) => m.revealed_at || (m.player1_id && m.player2_id)) ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-success bg-success/15 px-2.5 py-1 rounded-full border border-success/35 shadow-2xs">
                <CheckCircle2 className="w-3.5 h-3.5 text-success" /> Official Lineup Revealed
              </span>
            ) : !tie.lineup_locked_a && !tie.lineup_locked_b ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-info bg-info/15 px-2.5 py-1 rounded-full border border-info/35 shadow-2xs">
                <Clock className="w-3.5 h-3.5 text-info" /> Both teams yet to submit lineup
              </span>
            ) : !tie.lineup_locked_a ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-info bg-info/15 px-2.5 py-1 rounded-full border border-info/35 shadow-2xs">
                <Clock className="w-3.5 h-3.5 text-info" /> {tie.team_a?.short_name || tie.team_a?.name || "Team A"} yet to submit lineup
              </span>
            ) : !tie.lineup_locked_b ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-info bg-info/15 px-2.5 py-1 rounded-full border border-info/35 shadow-2xs">
                <Clock className="w-3.5 h-3.5 text-info" /> {tie.team_b?.short_name || tie.team_b?.name || "Team B"} yet to submit lineup
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-success bg-success/15 px-2.5 py-1 rounded-full border border-success/35 shadow-2xs">
                <CheckCircle2 className="w-3.5 h-3.5 text-success" /> Both lineups locked
              </span>
            )}
          </div>

          {/* Combined Action Row: Captain Submit + Official Override on same line */}
          <div className="w-full flex flex-wrap items-center justify-center gap-2">
            {/* Captain Submit Lineup Button */}
            {canSubmitLineup && tie.state !== 'COMPLETED' && (
              <Button
                size="sm"
                onClick={() => setActiveCaptainLineupTie({
                  tie,
                  team: userTeamData?.team,
                  side: mySide,
                  members: userTeamData?.members || []
                })}
                className={`rounded-xl font-black text-xs h-7.5 px-3 flex items-center gap-1.5 shadow-xs cursor-pointer ${
                  isMySideLocked
                    ? "bg-muted hover:bg-muted-strong text-soft"
                    : "bg-warning hover:bg-warning/90 text-warning-foreground animate-pulse"
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                {isMySideLocked ? "View My Lineup" : "Submit Lineup & Order"}
              </Button>
            )}

            {/* Official override: enter/lock a lineup for an absent captain */}
            {isUserOfficial && tie.state !== 'COMPLETED' && !isBothLocked && (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-0.5">On behalf:</span>
                {(['A', 'B'] as const).map((s) => {
                  const locked = s === 'A' ? tie.lineup_locked_a : tie.lineup_locked_b;
                  // Skip the side the current user already handles as its captain.
                  if (locked || (canSubmitLineup && s === mySide)) return null;
                  const t = s === 'A' ? tie.team_a : tie.team_b;
                  return (
                    <Button
                      key={s}
                      size="sm"
                      variant="outline"
                      disabled={overrideLoading === `${tie.id}-${s}`}
                      onClick={() => openOverrideLineup(tie, s)}
                      className="rounded-lg font-bold text-[11px] h-7 px-2.5 flex items-center gap-1.5 border-warning/40 text-warning hover:bg-warning/10"
                    >
                      {overrideLoading === `${tie.id}-${s}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldCheck className="w-3 h-3" />}
                      Enter {t?.short_name || t?.name || `Side ${s}`}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Teams Scoreboard — Team A name·logo  |  score  |  logo·name Team B */}
      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-3">
        {/* Team A — name then logo (logo sits beside the score) */}
        <div
          onClick={() => {
            const tData = {
              id: tie.team_a?.id || tie.team_a_id,
              name: tie.team_a?.name || "Team A",
              short_name: tie.team_a?.short_name,
              logo_url: tie.team_a?.logo_url,
              tournament_id: tournamentId,
            };
            if (tData.id) openTeamModal(tData, 'roster');
          }}
          className="flex items-center justify-end gap-2 sm:gap-2.5 min-w-0 text-right cursor-pointer group p-1 sm:p-1.5 rounded-2xl hover:bg-muted/80 active:scale-[0.99] transition border border-transparent hover:border-border-strong/80"
          title="Click to view Team A roster and matches"
          role="button"
          tabIndex={0}
        >
          <div className="min-w-0 flex-1 overflow-hidden">
            <h3 className="font-black text-xs sm:text-base text-foreground leading-tight group-hover:text-primary transition-colors truncate">
              {tie.team_a?.name || "Team A"}
            </h3>
            <span className="block text-[10px] sm:text-[11px] font-bold text-muted-foreground uppercase tracking-wider truncate">
              {tie.team_a?.short_name || "Side A"}
            </span>
          </div>
          <TeamLogo
            name={tie.team_a?.name || "Team A"}
            shortName={tie.team_a?.short_name}
            logoUrl={tie.team_a?.logo_url}
            size="md"
          />
        </div>

        {/* Score — tap to open rubber-by-rubber breakdown */}
        <button
          type="button"
          onClick={() => setScoreDetailTie(tie)}
          title="Tap for rubber-by-rubber scores"
          className="px-2.5 sm:px-4 py-1.5 rounded-2xl bg-card border border-border flex flex-col items-center justify-center shrink-0 shadow-xs min-w-[56px] sm:min-w-[68px] cursor-pointer hover:border-primary/50 hover:shadow-sm active:scale-[0.97] transition"
        >
          <span className="flex items-center justify-center gap-1.5 sm:gap-2.5">
            <span className="font-mono text-lg sm:text-2xl font-black text-foreground leading-none">
              {tie.score_team_a ?? 0}
            </span>
            <span className="text-muted-foreground font-bold leading-none">-</span>
            <span className="font-mono text-lg sm:text-2xl font-black text-foreground leading-none">
              {tie.score_team_b ?? 0}
            </span>
          </span>
          <span className="mt-0.5 text-[10px] sm:text-[10px] font-black uppercase tracking-wider text-primary/80 leading-none">
            Tap for ties
          </span>
        </button>

        {/* Team B — logo then name (logo sits beside the score) */}
        <div
          onClick={() => {
            const tData = {
              id: tie.team_b?.id || tie.team_b_id,
              name: tie.team_b?.name || "Team B",
              short_name: tie.team_b?.short_name,
              logo_url: tie.team_b?.logo_url,
              tournament_id: tournamentId,
            };
            if (tData.id) openTeamModal(tData, 'roster');
          }}
          className="flex items-center gap-2 sm:gap-2.5 min-w-0 cursor-pointer group p-1 sm:p-1.5 rounded-2xl hover:bg-muted/80 active:scale-[0.99] transition border border-transparent hover:border-border-strong/80"
          title="Click to view Team B roster and matches"
          role="button"
          tabIndex={0}
        >
          <TeamLogo
            name={tie.team_b?.name || "Team B"}
            shortName={tie.team_b?.short_name}
            logoUrl={tie.team_b?.logo_url}
            size="md"
          />
          <div className="min-w-0 flex-1 overflow-hidden">
            <h3 className="font-black text-xs sm:text-base text-foreground leading-tight group-hover:text-primary transition-colors truncate">
              {tie.team_b?.name || "Team B"}
            </h3>
            <span className="block text-[10px] sm:text-[11px] font-bold text-muted-foreground uppercase tracking-wider truncate">
              {tie.team_b?.short_name || "Side B"}
            </span>
          </div>
        </div>
      </div>

      {/* Scheduled Date, Day, Time & Court bar (Same row) */}
      <div className="px-3.5 sm:px-5 py-2 bg-muted/20 border-t border-border/80 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {tie.scheduled_at ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-soft bg-muted px-2.5 py-1 rounded-xl border border-border-strong/60 shadow-2xs">
              <Clock className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>
                {formatDate(tie.scheduled_at, { weekday: "short", year: "never" })}
              </span>
              <span className="text-muted-foreground font-normal">•</span>
              <span>
                {formatTime(tie.scheduled_at)}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-warning bg-warning/10 px-2.5 py-1 rounded-xl border border-warning/20">
              <Clock className="w-3.5 h-3.5 text-warning shrink-0" />
              Date & Time not set
            </span>
          )}

          {(() => {
            const court = tieMatches.find((m) => m.court_number)?.court_number;
            if (court) {
              return (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-primary bg-primary/10 px-2.5 py-1 rounded-xl border border-primary/20">
                  <MapPin className="w-3 h-3 text-primary shrink-0" />
                  {court.toUpperCase().startsWith('COURT') || court.toUpperCase().startsWith('C') ? court : `Court ${court}`}
                </span>
              );
            }
            return (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-warning bg-warning/10 px-2.5 py-1 rounded-xl border border-warning/20">
                <MapPin className="w-3 h-3 text-warning shrink-0" />
                Court not assigned
              </span>
            );
          })()}
        </div>

        <div className="text-[11px] text-muted-foreground font-medium whitespace-nowrap">
          {tieMatches.length} rubbers scheduled
        </div>
      </div>
    </div>

    {/* Rubbers List in Official Playing Order */}
    {isExpanded && (
      <div className="p-4 sm:p-5 space-y-3 bg-card">
        <div className="text-[11px] font-black uppercase tracking-wider text-muted-foreground flex items-center justify-between pb-1 border-b border-border">
          <span>Rubbers (Ordered by Official Match Playing Sequence)</span>
          <span>{tieMatches.length} Matches</span>
        </div>

        <div className="space-y-3">
          {tieMatches.map((rubber, index: number) => (
            <RubberCard key={rubber.id} rubber={rubber} index={index} tournamentId={tournamentId} tieAudits={tieAudits} />
          ))}
        </div>
      </div>
    )}
  </div>
  );
}
