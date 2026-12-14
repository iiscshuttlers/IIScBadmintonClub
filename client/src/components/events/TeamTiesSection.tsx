import React, { useState } from 'react';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { teamService } from '@/services/teamService';
import { useAuth } from '@/contexts/AuthContext';
import {
  Users,
  ShieldAlert,
  Eye,
  ArrowUpDown,
  Loader2,
  X,
  Swords,
  AlertCircle,
  Crown,
  Shield,
  CalendarClock,
  Filter,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from 'wouter';
import { TieUmpireConsole } from '@/components/umpire/TieUmpireConsole';
import { TieVisualLineupModal } from '@/components/events/TieVisualLineupModal';
import { useTeamModal } from '@/contexts/TeamModalContext';
import { PlayerMatchBanner } from '@/components/events/PlayerMatchBanner';
import type { Tournament } from '@/types/tournament';
import type {
  TeamMemberWithPlayer,
  TieLineupAuditWithNames,
  TieRubberRow,
  TieWithTeamsAndMatches,
} from '@/types/teamTie';
import type { ActiveCaptainLineup, StatusFilter } from './team-ties/types';
import { StatusFilterBar } from './team-ties/StatusFilterBar';
import { TieCard } from './team-ties/TieCard';
import { ScoreBreakdownModal } from './team-ties/ScoreBreakdownModal';
import { CaptainLineupModal } from './team-ties/CaptainLineupModal';
export { rubberView } from './team-ties/rubberView';
export type { RubberViewInput } from './team-ties/rubberView';

interface Props {
  tournamentId: string;
  tournament?: Tournament | null;
}

export function TeamTiesSection({ tournamentId, tournament }: Props) {
  const { session, isUmpire, isAdmin } = useAuth();
  const { openTeamModal } = useTeamModal();
  const [activeConsoleTie, setActiveConsoleTie] = useState<TieWithTeamsAndMatches | null>(null);
  const [activeVisualTie, setActiveVisualTie] = useState<TieWithTeamsAndMatches | null>(null);
  const [activeCaptainLineupTie, setActiveCaptainLineupTie] = useState<ActiveCaptainLineup | null>(null);
  const [expandedTieId, setExpandedTieId] = useState<string | null>(null);
  const [scoreDetailTie, setScoreDetailTie] = useState<TieWithTeamsAndMatches | null>(null);
  const [overrideLoading, setOverrideLoading] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  // Fetch current user's team membership and captain status
  const { data: userTeamData } = useQuery({
    queryKey: ['user_captain_team', tournamentId, session?.user?.id],
    queryFn: async () => {
      if (!session?.user?.id || !tournamentId) return null;
      return await teamService.getUserCaptainTeam(tournamentId, session.user.id);
    },
    enabled: !!session?.user?.id && !!tournamentId
  });

  // 1. Fetch ties
  const { data: ties = [], isLoading: tiesLoading } = useQuery({
    queryKey: ['team_ties', tournamentId],
    queryFn: async () => {
      // teamService types these rows as TournamentTie, which does not match the
      // columns the query selects (no state, lineup or score columns).
      const list = (await teamService.getTournamentTies(tournamentId)) as unknown as TieWithTeamsAndMatches[];
      const priority = (state: string) => {
        if (state === 'IN_PROGRESS') return 0;
        if (state === 'COMPLETED') return 2;
        return 1;
      };
      return [...list].sort((a, b) => {
        const pA = priority(a.state);
        const pB = priority(b.state);
        if (pA !== pB) return pA - pB;
        return (a.round_number || 1) - (b.round_number || 1) || a.tie_code.localeCompare(b.tie_code);
      });
    },
    enabled: !!tournamentId,
    refetchInterval: 5000 // Live polling while ties are in play
  });

  // 2. Fetch matches for all ties in this tournament
  const { data: allRubberMatches = [], isLoading: matchesLoading } = useQuery({
    queryKey: ['rubber_matches', tournamentId],
    queryFn: async () => {
      return (await teamService.getTournamentRubbers(tournamentId)) as TieRubberRow[];
    },
    enabled: !!tournamentId,
    refetchInterval: 5000
  });

  // 3. Fetch audit logs for substitution notices
  const { data: allAudits = [] } = useQuery<TieLineupAuditWithNames[]>({
    queryKey: ['tie_audits', tournamentId],
    queryFn: async () => {
      return await teamService.getTieLineupAudits(tournamentId);
    },
    enabled: !!tournamentId,
    refetchInterval: 5000
  });

  // Assigned organiser/referee/umpire for this tournament (per-tournament officials).
  // Declared before any early return so hook order stays stable.
  const { data: isAssignedOfficial = false } = useQuery({
    queryKey: ['tts_is_assigned_official', tournamentId, session?.user?.id],
    queryFn: async () => {
      if (!session?.user?.id) return false;
      return await teamService.checkIsOfficial(tournamentId, session.user.id);
    },
    enabled: !!session?.user?.id && !!tournamentId,
  });

  if (tiesLoading || matchesLoading) {
    return (
      <div className="py-12 text-center">
        <Loader2 className="w-8 h-8 animate-spin mx-auto text-primary" />
        <p className="text-xs text-muted-foreground mt-2 font-bold">Loading team ties &amp; lineups...</p>
      </div>
    );
  }

  if (ties.length === 0) {
    return (
      <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm p-6">
        <Users className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
        <h3 className="text-lg font-black text-soft">No Team Ties Scheduled</h3>
        <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
          Fixtures will appear here once the tournament manager creates the schedule.
        </p>
      </div>
    );
  }

  const isUserOfficial = isAdmin || isUmpire || isAssignedOfficial || (tournament?.created_by === session?.user?.id);

  // Official override: enter & lock a team's lineup on behalf of an absent captain.
  const openOverrideLineup = async (tie: TieWithTeamsAndMatches, side: 'A' | 'B') => {
    const teamId = side === 'A' ? tie.team_a_id : tie.team_b_id;
    const baseTeam = side === 'A' ? tie.team_a : tie.team_b;
    if (!teamId) { toast.error('No team assigned to this side yet.'); return; }
    
    const loadingKey = `${tie.id}-${side}`;
    setOverrideLoading(loadingKey);
    try {
      const members: TeamMemberWithPlayer[] = await teamService.getTeamRoster(teamId);

      // Ensure team object has tournaments relationship populated for tie format
      // (the tie's team embed never selects it, so this is always the section's tournament)
      const fullTeam = {
        ...baseTeam,
        id: teamId,
        tournaments: tournament
      };

      setActiveCaptainLineupTie({ tie, team: fullTeam, side, members: members || [], onBehalf: true });
    } catch (err: unknown) {
      toast.error((err instanceof Error && err.message) || 'Failed to load team roster');
    } finally {
      setOverrideLoading(null);
    }
  };

  // Helper to check if a tie is truly scheduled:
  // Requires both court assignment AND date/time (scheduled_at)
  const isTieScheduled = (t: TieWithTeamsAndMatches) => {
    const court = allRubberMatches.find((m) => m.tie_id === t.id && m.court_number)?.court_number || null;
    const hasCourt = !!court && court.toString().trim() !== '';
    const hasDateTime = !!t.scheduled_at;
    return hasCourt && hasDateTime;
  };

  // Helper to determine if tie is currently live
  const isTieLive = (t: TieWithTeamsAndMatches) => {
    const tieMatches = allRubberMatches.filter((m) => m.tie_id === t.id);
    const hasLiveMatch = tieMatches.some((m) => m.status === 'in_progress' || m.status === 'live');
    const hasScores = (t.score_team_a > 0 || t.score_team_b > 0);
    return t.state === 'IN_PROGRESS' && (hasLiveMatch || hasScores);
  };

  const filteredTies = (() => {
    const list = ties.filter((t) => {
      const live = isTieLive(t);
      const scheduled = isTieScheduled(t);

      if (statusFilter === 'LIVE' && !live) return false;
      if (statusFilter === 'SCHEDULED' && (!scheduled || live || t.state === 'COMPLETED')) return false;
      if (statusFilter === 'UNSCHEDULED' && (scheduled || live || t.state === 'COMPLETED')) return false;

      return true;
    });

    const getTiePriority = (t: TieWithTeamsAndMatches) => {
      if (isTieLive(t)) return 0;
      if (t.state === 'COMPLETED') return 3;
      if (isTieScheduled(t)) return 1;
      return 2; // Unscheduled
    };

    return list.sort((a, b) => {
      const pA = getTiePriority(a);
      const pB = getTiePriority(b);
      if (pA !== pB) return pA - pB;

      if (pA === 1 && pB === 1 && a.scheduled_at && b.scheduled_at) {
        const timeDiff = new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime();
        if (timeDiff !== 0) return timeDiff;
      }

      return (a.round_number || 1) - (b.round_number || 1) || (a.tie_code || '').localeCompare(b.tie_code || '');
    });
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
        <div>
          <h2 className="text-lg font-black text-foreground flex items-center gap-2">
            <Swords className="w-5 h-5 text-primary" />
            Team Fixtures &amp; Official Playing Orders
          </h2>
          <p className="text-xs text-muted-foreground">
            Head-to-head ties, official court playing order, lineups, and substitution audit trail.
          </p>
        </div>
      </div>

      {/* Player Assigned Rubbers Banner */}
      <PlayerMatchBanner 
        tournamentId={tournamentId} 
        onNavigateToTie={(tieId) => {
          setExpandedTieId(tieId);
          const el = document.getElementById(`tie-card-${tieId}`);
          el?.scrollIntoView({ behavior: 'smooth' });
        }}
      />

      {/* Captain Desk Banner if user is captain of a team */}
      {userTeamData?.isCaptain && userTeamData?.team && (
        <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-warning/15 via-primary/10 to-transparent border border-warning/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gold/20 text-gold flex items-center justify-center shrink-0 shadow-inner">
              <Crown className="w-6 h-6 text-gold" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black uppercase text-warning tracking-wider">Captain Desk</span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-muted text-soft font-bold border border-border-strong">
                  {userTeamData.team.name}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Select any tie involving your team below to assign players, reorder the playing sequence, and lock secret lineups.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link href={`/team-hub/${userTeamData.team.id}`}>
              <Button size="sm" className="rounded-xl font-black text-xs bg-warning hover:bg-warning/90 text-warning-foreground flex items-center gap-1.5 shadow-sm cursor-pointer">
                <Shield className="w-3.5 h-3.5" /> Full Team Hub
              </Button>
            </Link>
          </div>
        </div>
      )}

      {/* Filter Bar (All, Live, Scheduled, Unscheduled) */}
      {ties.length > 0 && (
        <StatusFilterBar
          ties={ties}
          isTieLive={isTieLive}
          isTieScheduled={isTieScheduled}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          filteredTies={filteredTies}
        />
      )}

      <div className="grid grid-cols-1 gap-5">
        {filteredTies.length === 0 ? (
          <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm p-6">
            <CalendarClock className="w-10 h-10 text-faint mx-auto mb-3" />
            <h3 className="text-base font-black text-soft">No {statusFilter.toLowerCase()} ties found</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
              Try switching your filter to 'All' or adjusting the tournament schedule.
            </p>
          </div>
        ) : (
          filteredTies.map((tie) => (
            <TieCard
              key={tie.id}
              tie={tie}
              allRubberMatches={allRubberMatches}
              allAudits={allAudits}
              expandedTieId={expandedTieId}
              setExpandedTieId={setExpandedTieId}
              ties={ties}
              userTeamData={userTeamData}
              isAdmin={isAdmin}
              isTieScheduled={isTieScheduled}
              isTieLive={isTieLive}
              isUserOfficial={isUserOfficial}
              setActiveVisualTie={setActiveVisualTie}
              setActiveConsoleTie={setActiveConsoleTie}
              setActiveCaptainLineupTie={setActiveCaptainLineupTie}
              overrideLoading={overrideLoading}
              openOverrideLineup={openOverrideLineup}
              tournamentId={tournamentId}
              openTeamModal={openTeamModal}
              setScoreDetailTie={setScoreDetailTie}
            />
          ))
      )}
      </div>

      {/* Rubber-by-rubber Score Breakdown Popup */}
      {scoreDetailTie && (
        <ScoreBreakdownModal
          scoreDetailTie={scoreDetailTie}
          allRubberMatches={allRubberMatches}
          tournamentId={tournamentId}
          setScoreDetailTie={setScoreDetailTie}
          setActiveVisualTie={setActiveVisualTie}
        />
      )}

      {/* Official Console Modal */}
      {activeConsoleTie && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-media/80 backdrop-blur-md animate-in fade-in overflow-hidden">
          <div className="bg-card w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl border border-border shadow-2xl p-5 sm:p-6 my-auto overflow-hidden">
            <div className="flex justify-between items-center pb-3 border-b border-border shrink-0">
              <span className="text-xs font-black uppercase text-muted-foreground">Match Official Desk</span>
              <button
                type="button"
                onClick={() => setActiveConsoleTie(null)}
                className="p-1 rounded-full text-muted-foreground hover:text-soft hover:bg-muted cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 min-h-0 pt-3 pr-1">
              <TieUmpireConsole
                tie={activeConsoleTie}
                tournament={tournament}
                onClose={() => setActiveConsoleTie(null)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Visual Lineup Modal */}
      {activeVisualTie && (() => {
        const isMyTeamA = userTeamData?.team?.id === activeVisualTie.team_a_id;
        const isMyTeamB = userTeamData?.team?.id === activeVisualTie.team_b_id;
        const captainSide = (userTeamData?.isCaptain && (isMyTeamA || isMyTeamB))
          ? (isMyTeamA ? ('A' as const) : ('B' as const))
          : null;

        return (
          <TieVisualLineupModal
            isOpen={!!activeVisualTie}
            onClose={() => setActiveVisualTie(null)}
            tie={activeVisualTie}
            tournament={tournament}
            viewerIsCaptainOf={captainSide}
            viewerIsOfficial={isUserOfficial}
            onSubmitLineup={(side) => {
              setActiveVisualTie(null);
              setActiveCaptainLineupTie({
                tie: activeVisualTie,
                team: userTeamData?.team,
                side,
                members: userTeamData?.members || [],
              });
            }}
            onEnterOnBehalf={(side) => {
              setActiveVisualTie(null);
              openOverrideLineup(activeVisualTie, side);
            }}
          />
        );
      })()}

      {/* Captain Lineup Builder Modal */}
      {activeCaptainLineupTie && (
        <CaptainLineupModal
          activeCaptainLineupTie={activeCaptainLineupTie}
          setActiveCaptainLineupTie={setActiveCaptainLineupTie}
        />
      )}
    </div>
  );
}
