import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  countTournamentEntries,
  fetchTournamentMatchesByNumber,
} from '@/services/tournamentService';
import { useAuth } from '@/contexts/AuthContext';
import { courtKey } from '@/lib/matchView';
import { HostSetupSections, canHostSetup } from '../HostSetupSections';
import { isRegistrationFlagOn } from '@/services/tournament/registrationEntries';
import { useTournamentReadiness } from '@/hooks/queries/useCheckins';
import { AllMatchesList } from '@/components/tournament/AllMatchesList';
import { CheckinStatCards, CourtsAndQueue, WhosHereRoster } from '@/components/checkin/OrganiserCheckin';
import { CheckinQrCode, CourtsNextUp, RunningLate } from '@/components/checkin/CourtTools';
import { SendReminderSheet } from '@/components/tournament/SendReminderSheet';
import type { OrganizerDashboardProps } from './types';
import { DashboardHeader, AttentionCards, type ViewTab, ViewTabs } from './shared';
import { PlayerRequestsCard } from './PlayerRequestsCard';
import { OrganiserQuestionsCard } from './OrganiserQuestionsCard';
import { PrintSheetsLink } from '@/components/print/PrintSheetsLink';

/* ------------------------------------------------------------------ */
/* Individual events                                                   */
/* ------------------------------------------------------------------ */

export function IndividualEventDashboard({ tournamentId, tournament }: OrganizerDashboardProps) {
  const { data: matches = [], isLoading, refetch } = useQuery({
    queryKey: ['organizer_ind_matches', tournamentId],
    queryFn: async () => {
      const data = await fetchTournamentMatchesByNumber(tournamentId);
      return data || [];
    },
    enabled: !!tournamentId,
    refetchInterval: 15000
  });

  // Entries, not registrations: players the organiser adds directly never get
  // a registration row. Matches the "N entered" count on the tournaments list.
  const { data: entryCount = 0 } = useQuery({
    queryKey: ['organizer_ind_entry_count', tournamentId],
    queryFn: () => countTournamentEntries(tournamentId),
    enabled: !!tournamentId,
    refetchInterval: 30000
  });

  const completedMatches = matches.filter((m) => m.status === 'completed');
  const inProgressMatches = matches.filter((m) => m.status === 'in_progress');
  // "Court" / "TBD" placeholders count as no court (same rule as the match list's filter).
  const matchesMissingCourt = matches.filter((m) => !courtKey(m.court_number) && m.status !== 'completed');
  const scheduledMatches = matches.filter((m) => m.status === 'scheduled' || !m.status);
  const completionRate = matches.length > 0 ? Math.round((completedMatches.length / matches.length) * 100) : 0;
  const unfinished = matches.length - completedMatches.length;

  const categories = useMemo(() => {
    const cats = new Set<string>();
    matches.forEach((m) => { if (m.category) cats.add(m.category); });
    return Array.from(cats).sort();
  }, [matches]);

  const [selectedFilter, setSelectedFilter] = useState<'ALL' | 'IN_PROGRESS' | 'UNASSIGNED_COURTS' | 'SCHEDULED'>('ALL');
  // Check-in readiness, courts and names: shared with the Umpire and Referee panels.
  const readiness = useTournamentReadiness(tournamentId);
  const { user } = useAuth();
  // The organiser panel is only shown to organisers; ORGANIZER officials get
  // the Registration view there too (in-app registration on).
  const hasSetup = canHostSetup(tournament, user?.id, true) || isRegistrationFlagOn(tournament);
  const checkinLive = unfinished > 0 && readiness.checkinsAvailable && readiness.matches.length > 0;

  const [messageOpen, setMessageOpen] = useState(false);

  type View = 'now' | 'matches' | 'checkin' | 'setup';
  const tabs: ViewTab<View>[] = [
    ...(unfinished > 0 ? [{ key: 'now' as const, label: 'Now', alert: inProgressMatches.length > 0 || matchesMissingCourt.length > 0 }] : []),
    { key: 'matches', label: 'Matches', count: matches.length },
    ...(checkinLive ? [{ key: 'checkin' as const, label: 'Check-in' }] : []),
    ...(hasSetup ? [{ key: 'setup' as const, label: 'Set-up' }] : []),
  ];
  // Registration notices link here with ?view=registration.
  const [chosenView, setChosenView] = useState<View | null>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'registration' ? 'setup' : null);
  const defaultView: View = matches.length === 0 && hasSetup ? 'setup' : unfinished > 0 ? 'now' : 'matches';
  const view: View = chosenView && tabs.some((t) => t.key === chosenView) ? chosenView : defaultView;

  // A card on Now opens the match list already filtered to it.
  const handleCardClick = (filter: typeof selectedFilter) => {
    setSelectedFilter(filter);
    setChosenView('matches');
  };

  return (
    <div className="space-y-3">
      <DashboardHeader
        title={tournament?.name || 'Organizer view'}
        tournamentId={tournamentId}
        onRefresh={() => refetch()}
        done={completedMatches.length}
        total={matches.length}
        percent={completionRate}
        unit="matches"
        stats={[
          { value: entryCount, label: entryCount === 1 ? 'entry' : 'entries' },
          { value: categories.length, label: categories.length === 1 ? 'format' : 'formats' },
        ]}
      />

      {/* Reschedule requests and wrong-score reports waiting on the officials. */}
      <PlayerRequestsCard tournamentId={tournamentId} />
      {/* Players' questions about the tournament: answer, pin for everyone, hide. */}
      <OrganiserQuestionsCard tournamentId={tournamentId} />

      {isLoading ? (
        <div className="rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">Loading matches…</div>
      ) : (
        <>
          <ViewTabs<View>
            tabs={tabs}
            value={view}
            onChange={(v) => {
              // Opening a view directly starts it unfiltered.
              setSelectedFilter('ALL');
              setChosenView(v);
            }}
            idBase="org-ind"
          />

          <div id="org-ind-panel" role="tabpanel" aria-labelledby={`org-ind-tab-${view}`} className="space-y-3">
            {view === 'now' && (
              <>
                <AttentionCards
                  loading={false}
                  selected={selectedFilter}
                  onSelect={handleCardClick}
                  items={[
                    { key: 'IN_PROGRESS', count: inProgressMatches.length, label: 'Live matches', tone: 'emerald' },
                    { key: 'UNASSIGNED_COURTS', count: matchesMissingCourt.length, label: 'Without a court', hint: 'Assign before play', tone: 'sky' },
                    { key: 'SCHEDULED', count: scheduledMatches.length, label: 'Still to play', tone: 'slate' },
                  ]}
                />
                <div className="flex flex-wrap justify-end gap-2">
                  {/* Paper backup for today's matches (score sheets + order of play). */}
                  <PrintSheetsLink tournamentId={tournamentId} />
                  <button
                    type="button"
                    onClick={() => setMessageOpen(true)}
                    className="min-h-[44px] rounded-xl border border-border-strong bg-card px-3 text-sm font-bold text-foreground"
                  >
                    Message players
                  </button>
                </div>
                {/* Free courts first: what to put on each, with or without check-ins. */}
                {readiness.matches.length > 0 && <CourtsNextUp data={readiness} tournamentId={tournamentId} />}
                {/* Player check-in: who's here at a glance, courts and the ready queue. */}
                {checkinLive && (
                  <>
                    <CheckinStatCards data={readiness} />
                    <CourtsAndQueue data={readiness} tournamentId={tournamentId} />
                  </>
                )}
                {readiness.matches.length > 0 && <RunningLate data={readiness} tournamentId={tournamentId} />}
                <CheckinQrCode tournamentId={tournamentId} tournamentName={tournament?.name} />
              </>
            )}

            {/* All matches: a card on Now picks its status or court filter. */}
            {view === 'matches' && (
              <AllMatchesList
                key={selectedFilter}
                tournamentId={tournamentId}
                data={readiness}
                initialStatus={selectedFilter === 'IN_PROGRESS' ? 'live' : selectedFilter === 'SCHEDULED' ? 'upcoming' : 'all'}
                initialCourt={selectedFilter === 'UNASSIGNED_COURTS' ? 'none' : ''}
                canUndo
              />
            )}

            {view === 'checkin' && <WhosHereRoster data={readiness} tournamentId={tournamentId} />}

            {/* The host's set-up tools (registrations, entries, scoring rules). */}
            {view === 'setup' && <HostSetupSections tournament={tournament} heading={false} organiser />}
          </div>
        </>
      )}
      <SendReminderSheet
        open={messageOpen}
        onClose={() => setMessageOpen(false)}
        tournament={{ id: tournamentId, name: tournament?.name ?? null, slug: tournament?.slug ?? null }}
      />
    </div>
  );
}
