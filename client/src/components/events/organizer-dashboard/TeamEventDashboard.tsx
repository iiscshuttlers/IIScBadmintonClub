import { useState, useMemo } from 'react';
import { isTieRevealed, tieCourts } from '../organizerTieStatus';
import { toast } from 'sonner';
import { TieUmpireConsole } from '@/components/umpire/TieUmpireConsole';
import { useTeamModal } from '@/contexts/TeamModalContext';
import { useAuth } from '@/contexts/AuthContext';
import { HostSetupSections, canHostSetup } from '../HostSetupSections';
import { calculateMinRosterRequirements, normalizeGender } from '@/lib/teamLineupRules';
import type { TieFormatConfig, TieFormatConfigObject, TieFormatRubber } from '@/types/teamTie';
import type { OrganizerDashboardProps, OrganizerTie, OrganizerTeam, Bottleneck } from './types';
import { plural, DashboardHeader, AttentionCards, type ViewTab, ViewTabs } from './shared';
import { PlayerRequestsCard } from './PlayerRequestsCard';
import { OrganiserQuestionsCard } from './OrganiserQuestionsCard';
import { PrintSheetsLink } from '@/components/print/PrintSheetsLink';
import { useOrganizerTeamData } from './useOrganizerTeamData';
import { TiesSection } from './TiesSection';
import { TeamRostersSection } from './TeamRostersSection';
import { BottleneckDrillDown } from './BottleneckDrillDown';
import { useTournamentReadiness } from '@/hooks/queries/useCheckins';
import { CheckinQrCode, CourtsNextUp, RunningLate } from '@/components/checkin/CourtTools';
import { SendReminderSheet } from '@/components/tournament/SendReminderSheet';

/* ------------------------------------------------------------------ */
/* Team events                                                         */
/* ------------------------------------------------------------------ */

export function TeamEventDashboard({ tournamentId, tournament }: OrganizerDashboardProps) {
  const { openTeamModal } = useTeamModal();
  const { user, profile } = useAuth();
  const [selectedTieForConsole, setSelectedTieForConsole] = useState<OrganizerTie | null>(null);
  // null = follow the event's stage (see defaultView below); otherwise the organiser's pick.
  const [chosenView, setChosenView] = useState<'ties' | 'teams' | 'setup' | null>(null);
  // Match-day tools shared with individual events: courts next up, running
  // late, the venue QR and messages (rubbers are tournament matches too).
  const readiness = useTournamentReadiness(tournamentId);
  const [messageOpen, setMessageOpen] = useState(false);

  // Current logged in user ID / player ID
  const currentUserId = user?.id;
  const currentPlayerId = profile?.id;

  const { ties, tiesLoading, refetchTies, matches, matchesLoading, refetchMatches, refetchTeams, teams } =
    useOrganizerTeamData(tournamentId, currentUserId, currentPlayerId);

  const handleRefreshAll = () => {
    refetchTies();
    refetchMatches();
    refetchTeams();
    toast.success('Organizer dashboard updated');
  };

  // Compute key action-required metrics
  const [selectedBottleneck, setSelectedBottleneck] = useState<'ALL' | Bottleneck>('ALL');
  const [showBottleneckModal, setShowBottleneckModal] = useState<boolean>(false);
  const [courtSubTab, setCourtSubTab] = useState<'ties' | 'rubbers'>('rubbers');

  const tiesWithMissingLineups = useMemo(() => {
    return ties.filter((t) => {
      return (!t.lineup_locked_a || !t.lineup_locked_b) && t.state !== 'COMPLETED';
    });
  }, [ties]);

  const tiesAwaitingReveal = useMemo(() => {
    return ties.filter((t) => {
      return t.lineup_locked_a && t.lineup_locked_b && !isTieRevealed(t.id, matches) && t.state !== 'COMPLETED';
    });
  }, [ties, matches]);

  const liveTiesInProgress = useMemo(() => {
    return ties.filter((t) => {
      return t.state === 'IN_PROGRESS';
    });
  }, [ties]);

  const matchesMissingCourt = useMemo(() => {
    return matches.filter((m) => {
      const courtVal = m.court_number;
      return !courtVal && m.status !== 'completed';
    });
  }, [matches]);

  const tiesMissingCourt = useMemo(() => {
    return ties.filter((t) => {
      return tieCourts(t.id, matches).length === 0 && t.state !== 'COMPLETED';
    });
  }, [ties, matches]);

  const completedMatchesCount = matches.filter((m) => m.status === 'completed').length;

  // Dynamic fallback for total teams in case team records are not yet linked or still loading
  const effectiveTotalTeams = useMemo(() => {
    if (teams.length > 0) return teams.length;
    const distinctTeamIds = new Set<string>();
    ties.forEach((t) => {
      if (t.team_a_id) distinctTeamIds.add(t.team_a_id);
      if (t.team_b_id) distinctTeamIds.add(t.team_b_id);
    });
    return distinctTeamIds.size;
  }, [teams.length, ties]);

  // Rubbers count or expected rubbers from ties
  const rawFormat = tournament?.tie_format_config as TieFormatConfig | null | undefined;
  const rubbersPerTie = useMemo(() => {
    if (Array.isArray(rawFormat)) return rawFormat.length;
    if (rawFormat?.rubbers && Array.isArray(rawFormat.rubbers)) return rawFormat.rubbers.length;
    return 5; // standard default for team events
  }, [rawFormat]);

  const totalExpectedRubbers = matches.length > 0 ? matches.length : ties.length * rubbersPerTie;

  const matchCompletionRate = totalExpectedRubbers > 0
    ? Math.round((completedMatchesCount / totalExpectedRubbers) * 100)
    : 0;

  // Detailed calculations for bottlenecks
  const missingLineupsStats = useMemo(() => {
    let teamAMissingCount = 0;
    let teamBMissingCount = 0;
    let bothMissingCount = 0;
    let oneMissingCount = 0;

    tiesWithMissingLineups.forEach((t) => {
      const aMissing = !t.lineup_locked_a;
      const bMissing = !t.lineup_locked_b;
      if (aMissing && bMissing) {
        bothMissingCount++;
      } else if (aMissing || bMissing) {
        oneMissingCount++;
      }
      if (aMissing) teamAMissingCount++;
      if (bMissing) teamBMissingCount++;
    });

    const totalMissingTeams = teamAMissingCount + teamBMissingCount;

    return {
      tiesCount: tiesWithMissingLineups.length,
      totalMissingTeams,
      bothMissingCount,
      oneMissingCount,
      teamAMissingCount,
      teamBMissingCount
    };
  }, [tiesWithMissingLineups]);

  // Combined unassigned courts metrics
  const unassignedCourtsStats = useMemo(() => {
    return {
      tiesCount: tiesMissingCourt.length,
      rubbersCount: matchesMissingCourt.length,
      // Total items requiring court assignment:
      // If rubbers exist in DB, rubbersCount is primary; if rubbers are not generated yet, tiesCount is primary
      primaryCount: matchesMissingCourt.length > 0 ? matchesMissingCourt.length : tiesMissingCourt.length,
      primaryUnit: matchesMissingCourt.length > 0 ? 'Rubbers' : 'Ties'
    };
  }, [tiesMissingCourt, matchesMissingCourt]);

  // Filtered ties or matches based on selected bottleneck
  const displayedTies = useMemo(() => {
    if (selectedBottleneck === 'MISSING_LINEUPS') return tiesWithMissingLineups;
    if (selectedBottleneck === 'AWAITING_REVEAL') return tiesAwaitingReveal;
    if (selectedBottleneck === 'LIVE_TIES') return liveTiesInProgress;
    if (selectedBottleneck === 'UNASSIGNED_COURTS') return tiesMissingCourt;
    return ties;
  }, [selectedBottleneck, ties, tiesWithMissingLineups, tiesAwaitingReveal, liveTiesInProgress, tiesMissingCourt]);

  const handleCardClick = (type: Bottleneck) => {
    setSelectedBottleneck(prev => prev === type ? 'ALL' : type);
    setShowBottleneckModal(true);
    if (type === 'UNASSIGNED_COURTS') {
      setCourtSubTab(matchesMissingCourt.length > 0 ? 'rubbers' : 'ties');
    }
  };

  // Minimum roster is the same for every team: it comes from the tie format and the repeat rules.
  const rosterRequirement = useMemo(() => {
    let currentRubbers: TieFormatRubber[] = [];
    if (Array.isArray(rawFormat)) currentRubbers = rawFormat;
    else if (rawFormat?.rubbers && Array.isArray(rawFormat.rubbers)) currentRubbers = rawFormat.rubbers;

    const rulesObj: TieFormatConfigObject = typeof rawFormat === 'object' && !Array.isArray(rawFormat) ? rawFormat : {};
    const dynReq = currentRubbers.length > 0
      ? calculateMinRosterRequirements(currentRubbers, {
          max_rubbers_per_male: rulesObj.max_rubbers_per_male ?? tournament?.max_rubbers_per_player ?? 2,
          max_rubbers_per_female: rulesObj.max_rubbers_per_female ?? tournament?.max_rubbers_per_player ?? 2,
          allow_same_discipline_repeat: rulesObj.allow_same_discipline_repeat ?? false,
          ignore_gender_rules: tournament?.ignore_gender_rules,
          team_roster_min: tournament?.team_roster_min
        })
      : null;

    const minRequired = dynReq?.minTotalPlayers || tournament?.team_roster_min || 4;
    return { dynReq, minRequired };
  }, [rawFormat, tournament]);

  const rosterRows = useMemo(() => {
    const { dynReq, minRequired } = rosterRequirement;
    return teams.map((t) => {
      const activeCount = t.members?.filter((m) => m.status === 'ACTIVE').length || 0;
      const isReady = activeCount >= minRequired;
      const pct = Math.min(100, Math.round((activeCount / minRequired) * 100));

      // Check gender balance against dynamic requirements
      let activeMales = 0;
      let activeFemales = 0;
      (t.members || []).forEach((m) => {
        if (m.status !== 'ACTIVE') return;
        const g = normalizeGender(m.player?.gender);
        if (g === 'Female') activeFemales++;
        else activeMales++;
      });

      const maleDeficit = dynReq ? Math.max(0, dynReq.minMalePlayers - activeMales) : 0;
      const femaleDeficit = dynReq ? Math.max(0, dynReq.minFemalePlayers - activeFemales) : 0;
      const isFullyReady = isReady && maleDeficit === 0 && femaleDeficit === 0;
      const neededCount = Math.max(0, minRequired - activeCount);

      // Check if current logged-in user belongs to this team
      const isMyTeam = !!((t.captain_id && (t.captain_id === currentUserId || t.captain_id === currentPlayerId)) ||
        (!!currentPlayerId && t.members?.some((m) => m.player_id === currentPlayerId)));

      const note = femaleDeficit > 0
        ? { text: `Needs ${plural(femaleDeficit, 'woman', 'women')}`, className: 'text-warning' }
        : maleDeficit > 0
          ? { text: `Needs ${plural(maleDeficit, 'man', 'men')}`, className: 'text-info' }
          : !isReady
            ? { text: `${neededCount} more needed`, className: 'text-warning' }
            : { text: 'Ready', className: 'text-success' };

      return { team: t, activeCount, minRequired, isReady, isFullyReady, pct, activeMales, activeFemales, isMyTeam, note };
    });
  }, [teams, rosterRequirement, currentUserId, currentPlayerId]);

  const readyTeamCount = rosterRows.filter((r) => r.isFullyReady).length;

  type View = 'ties' | 'teams' | 'setup';
  const hasSetup = canHostSetup(tournament, currentUserId, true);
  const teamsNotReady = readyTeamCount < rosterRows.length;
  const tabs: ViewTab<View>[] = [
    { key: 'ties', label: 'Ties', count: ties.length, alert: liveTiesInProgress.length > 0 || tiesAwaitingReveal.length > 0 },
    { key: 'teams', label: 'Teams', count: rosterRows.length, alert: teamsNotReady },
    ...(hasSetup ? [{ key: 'setup' as const, label: 'Set-up' }] : []),
  ];
  // Before any tie exists the host is still setting up; while teams are short
  // of players their rosters come first; otherwise the ties.
  const defaultView: View = ties.length === 0 && hasSetup ? 'setup' : ties.length === 0 && teamsNotReady ? 'teams' : 'ties';
  const view: View = chosenView && tabs.some((t) => t.key === chosenView) ? chosenView : defaultView;

  const openRoster = (t: OrganizerTeam) => openTeamModal({
    id: t.id,
    name: t.name,
    short_name: t.short_name,
    pool: t.pool,
    captain_id: t.captain_id,
    tournament_id: tournamentId,
    logo_url: t.logo_url
  }, 'roster');

  const modalHeading: Record<Bottleneck, { title: string; text: string }> = {
    MISSING_LINEUPS: {
      title: `Missing lineups (${tiesWithMissingLineups.length})`,
      text: `${plural(missingLineupsStats.totalMissingTeams, 'team')} still to lock a lineup.`,
    },
    AWAITING_REVEAL: {
      title: `Ready to reveal (${tiesAwaitingReveal.length})`,
      text: 'Both lineups are locked. Open a tie to reveal them.',
    },
    LIVE_TIES: {
      title: `Live ties (${liveTiesInProgress.length})`,
      text: 'Open a tie to follow its rubbers and enter scores.',
    },
    UNASSIGNED_COURTS: {
      title: `No court yet (${unassignedCourtsStats.primaryCount} ${unassignedCourtsStats.primaryUnit.toLowerCase()})`,
      text: 'Assign a court before play can start.',
    },
  };

  return (
    <div className="space-y-3">
      <DashboardHeader
        title={tournament?.name || 'Organizer view'}
        tournamentId={tournamentId}
        onRefresh={handleRefreshAll}
        done={completedMatchesCount}
        total={totalExpectedRubbers}
        percent={matchCompletionRate}
        unit="rubbers"
        stats={[
          { value: ties.length, label: ties.length === 1 ? 'tie' : 'ties' },
          { value: effectiveTotalTeams, label: effectiveTotalTeams === 1 ? 'team' : 'teams' },
        ]}
      />

      {/* Reschedule requests and wrong-score reports waiting on the officials. */}
      <PlayerRequestsCard tournamentId={tournamentId} />
      {/* Players' questions about the tournament: answer, pin for everyone, hide. */}
      <OrganiserQuestionsCard tournamentId={tournamentId} />

      <ViewTabs<View> tabs={tabs} value={view} onChange={(v) => setChosenView(v)} idBase="org-team" />

      <div id="org-team-panel" role="tabpanel" aria-labelledby={`org-team-tab-${view}`} className="space-y-3">
      {view === 'ties' && (
      <>
      <AttentionCards
        loading={tiesLoading || matchesLoading}
        selected={selectedBottleneck}
        onSelect={handleCardClick}
        items={[
          {
            key: 'MISSING_LINEUPS',
            count: tiesWithMissingLineups.length,
            label: 'Ties missing a lineup',
            hint: `${plural(missingLineupsStats.totalMissingTeams, 'team')} yet to lock`,
            tone: 'amber',
          },
          {
            key: 'AWAITING_REVEAL',
            count: tiesAwaitingReveal.length,
            label: 'Ready to reveal',
            hint: 'Both lineups locked',
            tone: 'amber',
          },
          {
            key: 'LIVE_TIES',
            count: liveTiesInProgress.length,
            label: 'Live ties',
            tone: 'emerald',
          },
          {
            key: 'UNASSIGNED_COURTS',
            count: unassignedCourtsStats.primaryCount,
            label: `${unassignedCourtsStats.primaryUnit} without a court`,
            hint: matchesMissingCourt.length > 0 && tiesMissingCourt.length > 0
              ? `${plural(tiesMissingCourt.length, 'tie')} without one too`
              : undefined,
            tone: 'sky',
          },
        ]}
      />

      {/* Ties */}
      <TiesSection
        selectedBottleneck={selectedBottleneck}
        setSelectedBottleneck={setSelectedBottleneck}
        ties={ties}
        displayedTies={displayedTies}
        matches={matches}
        setSelectedTieForConsole={setSelectedTieForConsole}
      />

      <div className="flex flex-wrap justify-end gap-2">
        {/* Paper backup for today's rubbers (score sheets + order of play). */}
        <PrintSheetsLink tournamentId={tournamentId} />
        <button
          type="button"
          onClick={() => setMessageOpen(true)}
          className="min-h-[44px] rounded-xl border border-border-strong bg-card px-3 text-sm font-bold text-foreground"
        >
          Message players
        </button>
      </div>
      {readiness.matches.length > 0 && <CourtsNextUp data={readiness} tournamentId={tournamentId} />}
      {readiness.matches.length > 0 && <RunningLate data={readiness} tournamentId={tournamentId} />}
      <CheckinQrCode tournamentId={tournamentId} tournamentName={tournament?.name} />

      </>
      )}

      {/* Team rosters: who is short of players, your team first. */}
      {view === 'teams' && (
      <TeamRostersSection rosterRows={rosterRows} readyTeamCount={readyTeamCount} openRoster={openRoster} />
      )}

      {/* The host's set-up tools (registrations, scoring rules). */}
      {view === 'setup' && <HostSetupSections tournament={tournament} heading={false} organiser />}
      </div>

      {/* Bottleneck drill-down */}
      {showBottleneckModal && selectedBottleneck !== 'ALL' && (
        <BottleneckDrillDown
          selectedBottleneck={selectedBottleneck}
          modalHeading={modalHeading}
          missingLineupsStats={missingLineupsStats}
          courtSubTab={courtSubTab}
          setCourtSubTab={setCourtSubTab}
          tiesMissingCourt={tiesMissingCourt}
          matchesMissingCourt={matchesMissingCourt}
          ties={ties}
          displayedTies={displayedTies}
          matches={matches}
          setShowBottleneckModal={setShowBottleneckModal}
          setSelectedTieForConsole={setSelectedTieForConsole}
        />
      )}

      {/* Tie Umpire Console Modal / Sheet */}
      {selectedTieForConsole && (
        <TieUmpireConsole
          tie={selectedTieForConsole}
          tournament={tournament}
          onClose={() => {
            setSelectedTieForConsole(null);
            handleRefreshAll();
          }}
        />
      )}
      <SendReminderSheet
        open={messageOpen}
        onClose={() => setMessageOpen(false)}
        tournament={{ id: tournamentId, name: tournament?.name ?? null, slug: tournament?.slug ?? null }}
      />
    </div>
  );
}
