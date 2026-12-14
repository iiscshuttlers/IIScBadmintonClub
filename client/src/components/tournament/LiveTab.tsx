import { winningSide } from "@/lib/matchResult";
import { useState, useEffect } from "react";
import { MyEntryPanel } from "@/components/registration/MyEntryPanel";
import { parseCategory } from "@/lib/tournamentRoutes";
import { fetchTournaments, fetchUserTournamentRoles } from "@/services/tournamentService";
import {
  Clock,
  FileText,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLiveMatches } from "@/hooks/useLiveMatches";
import { useFeedMatches } from "@/hooks/useFeedMatches";
import { usePlayerMatches } from "@/hooks/usePlayerMatches";
import { useQueryState } from "@/hooks/useQueryState";
import { LiveScoreSection } from "@/components/events/LiveScoreSection";
import { LiveStandingsSection } from "@/components/events/LiveStandingsSection";
import { LivePlayersSection } from "@/components/events/LivePlayersSection";
import { LiveTeamsSection } from "@/components/events/LiveTeamsSection";
import { MatchCentre } from "@/components/match/MatchCentre";
import { LiveScoreTicker } from "@/components/match/LiveScoreTicker";
import { TournamentStatsTab } from "@/components/match/TournamentStatsTab";
import { MatchListItem } from "@/components/tournament/MatchListItem";
import {
  canonicalForLiveSubTab,
  liveSubTabFor,
  type LiveSubTab,
} from "@/lib/tournamentRoutes";
import { TeamTiesSection } from "@/components/events/TeamTiesSection";
import { TournamentDetailsTab } from "@/components/tournament/TournamentDetailsTab";
import { MatchPredictionCard } from "@/components/feed/MatchPredictions";
import ErrorBoundary from "@/components/ErrorBoundary";
import { BarChart3 } from "lucide-react";
import { TournamentNextMatch } from "@/components/tournament/TournamentNextMatch";
import { useMyTournamentRoles } from "@/hooks/useMyTournamentRoles";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { ThemeScope } from "@/components/tournament/ThemeScope";
import { RegisterModal } from "@/components/tournament/RegisterModal";
import { getEventFamily } from "@/lib/tournamentTheme";
import type { LiveTabProps } from "./live-tab/types";
import { renderSkeleton, partitionFeedMatches } from "./live-tab/liveTabHelpers";
import { useMatchPicks } from "./live-tab/useMatchPicks";
import { NoLiveTournament } from "./live-tab/NoLiveTournament";
import { LiveTabHeader } from "./live-tab/LiveTabHeader";
import { LiveTabSectionNav } from "./live-tab/LiveTabSectionNav";
import { MatchFilters } from "./live-tab/MatchFilters";
import { MyMatchesView } from "./live-tab/MyMatchesView";
import { MatchStatusTabs } from "./live-tab/MatchStatusTabs";
import { NoMatchesState } from "./live-tab/NoMatchesState";
import { LiveTabPanels } from "./live-tab/LiveTabPanels";
export type { LiveTabRoute, LiveTabProps } from "./live-tab/types";

export function LiveTab({ embedded = false, route }: LiveTabProps = {}) {
  const { session, profile: ownProfile, isUmpire, isAdmin } = useAuth();
  const { liveMatchIds, hasLiveMatches } = useLiveMatches();

  const [querySubTab, setQuerySubTab] = useQueryState<LiveSubTab>("subtab", "matches");
  const isRouteTeam = route?.tournament?.format_family === "TEAM";
  const activeSubTab: LiveSubTab = route ? liveSubTabFor(route.tab, route.panel, isRouteTeam) : querySubTab;
  const setActiveSubTab = (sub: LiveSubTab) => {
    if (route) route.navigate(canonicalForLiveSubTab(sub, route.tab));
    else setQuerySubTab(sub);
  };
  const [activeTournament, setActiveTournament] = useState<any | null>(route?.tournament ?? null);
  /** Broadcast cards shown on the Live tab; the Match Centre opens on Upcoming when there are some. */
  const [broadcastLiveCount, setBroadcastLiveCount] = useState(0);
  // Same query the Tournaments hub uses, so the Register button can say "pending" / "registered".
  const { myRoles, refetch: refetchMyRoles } = useMyTournamentRoles(
    session?.user?.id ?? null,
    activeTournament ? [activeTournament] : [],
    ownProfile?.id ?? null,
  );
  const myRegistration = activeTournament ? myRoles.get(activeTournament.id)?.registration : undefined;
  const [tournaments, setTournaments] = useState<any[]>(route ? [route.tournament] : []);

  // Route mode: keep the routed tournament in sync (e.g. after a refetch).
  useEffect(() => {
    if (!route) return;
    setActiveTournament(route.tournament);
    setTournaments([route.tournament]);
    setTournamentFilter(route.tournament.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.tournament]);

  useEffect(() => {
    if (route) return; // the route owns tournament selection; never fall back
    const searchParams = new URLSearchParams(window.location.search);
    const queryTournamentId = searchParams.get("id") || searchParams.get("tournament_id");

    async function loadTournaments() {
      const data = await fetchTournaments();

      if (data && data.length > 0) {
        setTournaments(data);
        if (queryTournamentId) {
          const match = data.find((t: any) => t.id === queryTournamentId);
          if (match) {
            setActiveTournament(match);
            setTournamentFilter(match.id);
            return;
          }
        }
        // Live shows what's on now (or next). Completed/archived events live on
        // the Tournaments page; falling back to them made Live look stale.
        const current =
          data.find((t: any) => t.status === "active") ||
          data.find((t: any) => t.status === "upcoming");
        if (current) {
          setActiveTournament(current);
          setTournamentFilter(current.id);
        }
      }
    }

    loadTournaments();
  }, []);

  const activeTournamentId = activeTournament?.id;

  const handleSelectTournament = (tId: string) => {
    const selected = tournaments.find((t: any) => t.id === tId);
    if (selected) {
      setActiveTournament(selected);
      setTournamentFilter(tId);
      const url = new URL(window.location.href);
      url.searchParams.set("id", tId);
      window.history.replaceState({}, "", url.toString());
    }
  };

  const [feedView, setFeedView] = useQueryState<"my" | "tournament">("feed", "tournament", true);

  // Dynamic URL syncing for Tournament Matches — use replace so filters
  // don't create back-button history entries; only the primary subtab does.
  const [queryMatchStatus, setQueryMatchStatus] = useQueryState<"upcoming" | "completed">("m_status", "upcoming", true);
  const matchStatus: "upcoming" | "completed" = route ? (route.tab === "results" ? "completed" : "upcoming") : queryMatchStatus;
  const setMatchStatus = (status: "upcoming" | "completed") => {
    if (route) route.navigate({ tab: status === "completed" ? "results" : "live", panel: null });
    else setQueryMatchStatus(status);
  };
  // Canonical URLs use `cat` (shared with the Players view); the query-string mode (no route) keeps `m_cat`.
  const [matchCat, setMatchCat] = useQueryState<"ALL" | "MS" | "MD" | "XD" | "WS" | "WD">(route ? "cat" : "m_cat", "ALL", true);

  const [isGlobalReminderOpen, setIsGlobalReminderOpen] = useState(false);
  const [showRegister, setShowRegister] = useState(false);

  // Is the viewer an assigned official (umpire/organiser/referee) for the active tournament?
  const [liveOfficialRoles, setLiveOfficialRoles] = useState<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    const pid = ownProfile?.id;
    if (!activeTournamentId || !pid) { setLiveOfficialRoles(new Set()); return; }
    (async () => {
      const roles = await fetchUserTournamentRoles(activeTournamentId, pid);
      if (!cancelled) setLiveOfficialRoles(new Set(roles));
    })();
    return () => { cancelled = true; };
  }, [activeTournamentId, ownProfile?.id]);
  const isLiveUmpire = liveOfficialRoles.has("UMPIRE");
  const isLiveOrganizer = liveOfficialRoles.has("ORGANIZER");
  const isLiveReferee = liveOfficialRoles.has("REFEREE");
  const isLiveCreator = !!session?.user?.id && activeTournament?.created_by === session.user.id;
  // Staff panels follow what the server lets each role do:
  // Referee desk: admins, organisers (and the creator) and referees.
  const canReferee = isAdmin || isLiveOrganizer || isLiveReferee || isLiveCreator;

  const initialTournamentId = route
    ? route.tournament.id
    : typeof window !== "undefined"
      ? (new URLSearchParams(window.location.search).get("id") || new URLSearchParams(window.location.search).get("tournament_id") || "all")
      : "all";

  const {
    loading,
    matches,
    displayMatches,
    limitCount,
    setLimitCount,
    courtUtil,
    matchOfTheDayId,
    weeklyRecap,
    timeFilter,
    setTimeFilter,
    tournamentFilter,
    setTournamentFilter,
    searchQuery,
    setSearchQuery
  } = useFeedMatches(ownProfile, 2000, initialTournamentId);

  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && displayMatches.length > 0) {
      const hash = window.location.hash;
      if (hash && hash.startsWith('#match-card-')) {
        setTimeout(() => {
          const elId = hash.substring(1);
          const matchId = elId.replace('match-card-', '');
          setExpandedMatchId(matchId);

          const el = document.getElementById(elId);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.classList.add('ring-4', 'ring-info', 'ring-offset-2', 'ring-offset-background', 'transition-all', 'duration-700');
            setTimeout(() => {
              el.classList.remove('ring-4', 'ring-info', 'ring-offset-2', 'ring-offset-background');
            }, 3000);
          }
        }, 500); // Allow time for DOM to paint
      } else if (!expandedMatchId) {
        const liveMatch = displayMatches.find(m => m.status === 'in_progress');
        if (liveMatch) {
          setExpandedMatchId(liveMatch.id);
        } else if (matchOfTheDayId) {
          setExpandedMatchId(matchOfTheDayId);
        }
      }
    }
  }, [loading, displayMatches.length, matchOfTheDayId]);

  const { matches: myAllMatches } = usePlayerMatches(ownProfile?.id);

  const { picks, revealedMatchIds, handlePick, handleToggleReveal } = useMatchPicks(ownProfile, isAdmin);

  if (!activeTournamentId && !hasLiveMatches) {
    return (
      <NoLiveTournament />
    );
  }

  return (
    <ThemeScope family={getEventFamily(activeTournament || {})} className="container mx-auto px-4 max-w-3xl mt-8 pb-10">
      {activeTournament && (
        <LiveTabHeader
          activeTournament={activeTournament}
          embedded={embedded}
          tournaments={tournaments}
          handleSelectTournament={handleSelectTournament}
          session={session}
          myRegistration={myRegistration}
          route={route}
          setShowRegister={setShowRegister}
        />
      )}

      {activeTournament && showRegister && (
        <RegisterModal
          open={showRegister}
          onClose={() => setShowRegister(false)}
          onRegistered={() => refetchMyRoles()}
          tournament={{
            id: activeTournament.id,
            name: activeTournament.name,
            categories: activeTournament.categories,
            tournament_type: activeTournament.tournament_type,
            format_family: activeTournament.format_family,
            counts_for_elo: activeTournament.counts_for_elo,
          }}
        />
      )}

      {route && activeTournament && session && (
        <TournamentNextMatch tournamentId={activeTournament.id} tournamentName={activeTournament.name} />
      )}

      {/* Score strip on every tab except Live, which already leads with live cards. */}
      {route && activeTournamentId && route.tab !== "live" && <LiveScoreTicker tournamentId={activeTournamentId} />}

      {/* Wrapping pill rows: sections first, then personal views, then staff tools in one menu. */}
      <LiveTabSectionNav
        isUmpire={isUmpire}
        isAdmin={isAdmin}
        isLiveUmpire={isLiveUmpire}
        isLiveOrganizer={isLiveOrganizer}
        canReferee={canReferee}
        activeTournament={activeTournament}
        session={session}
        route={route}
        isRouteTeam={isRouteTeam}
        activeSubTab={activeSubTab}
        setActiveSubTab={setActiveSubTab}
      />

      {route?.beforeContent}

      {/* My entry (in-app registration; canonical route, flag on) */}
      {route && route.panel === "my-entry" && activeTournament && (
        <div className="mb-6">
          <MyEntryPanel
            tournament={activeTournament}
            playerId={ownProfile?.id ?? null}
            playerGender={ownProfile?.gender ?? null}
            signedIn={!!session}
            initialCategory={parseCategory(typeof window !== "undefined" ? window.location.search : "", activeTournament.categories)}
          />
        </div>
      )}

      {/* Players / Teams (canonical route only) */}
      {route && activeSubTab === "players" && activeTournament && (
        <div className="mb-6 bg-card rounded-3xl shadow-sm border border-border p-4 sm:p-6">
          {isRouteTeam ? (
            <LiveTeamsSection tournamentId={activeTournament.id} showParticipants={activeTournament.show_participants} />
          ) : (
            <LivePlayersSection
              tournamentId={activeTournament.id}
              categories={activeTournament.categories || []}
              showParticipants={activeTournament.show_participants}
              tournament={activeTournament}
            />
          )}
        </div>
      )}

      {/* 0. Details */}
      {!loading && activeSubTab === "details" && (
        <div className="mb-6">
          {activeTournament ? (
            <TournamentDetailsTab tournament={activeTournament} playerName={ownProfile?.full_name || null} />
          ) : (
            <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm">
              <FileText className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="text-lg font-black text-soft">No Tournament Details</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
                No active or selected tournament was found.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Sports-site plan item 8: tournament stats, live from finished matches. */}
      {route && route.tab === "stats" && !route.panel && activeTournamentId && (
        <TournamentStatsTab
          tournamentId={activeTournamentId}
          finished={route.lifecycle === "completed" || route.lifecycle === "archived"}
        />
      )}

      {/* WP6: canonical Live / Results tabs use the Match Centre. */}
      {route && activeSubTab === "matches" && activeTournamentId && (
        <>
          {route.tab === "live" && (
            <div className="-mx-4 sm:mx-0 mb-6">
              <LiveScoreSection tournamentId={activeTournamentId} onLiveCount={setBroadcastLiveCount} />
            </div>
          )}
          <MatchCentre
            key={route.tab}
            tournamentId={activeTournamentId}
            mode={route.tab === "results" ? "results" : "live"}
            liveShownAbove={route.tab === "live" && broadcastLiveCount > 0}
          />
          {route.tab === "results" && !isRouteTeam && (
            <div className="mb-6">
              <CollapsibleSection title="Stats" icon={<BarChart3 />} summary="Leaders, streaks and records from finished matches">
                <TournamentStatsTab
                  tournamentId={activeTournamentId}
                  finished={route.lifecycle === "completed" || route.lifecycle === "archived"}
                />
              </CollapsibleSection>
            </div>
          )}
        </>
      )}

      {/* 1. Matches (Scores & Log merged) and My Matches */}
      {!loading && ((activeSubTab === "matches" && !route) || activeSubTab === "my-matches") && (
        <div className="mb-6">
          {activeSubTab === "matches" && (!route || route.tab === "live") && (
            <div className="-mx-4 sm:mx-0 mb-6">
              <LiveScoreSection />
            </div>
          )}

          {activeSubTab === "matches" && activeTournament?.format_family === "TEAM" && activeTournamentId && (
            <div className="mb-6">
              <TeamTiesSection tournamentId={activeTournamentId} tournament={activeTournament} />
            </div>
          )}

          <MatchFilters
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            route={route}
            tournamentFilter={tournamentFilter}
            setTournamentFilter={setTournamentFilter}
            tournaments={tournaments}
            setActiveTournament={setActiveTournament}
            timeFilter={timeFilter}
            setTimeFilter={setTimeFilter}
          />

          {loading ? (
            renderSkeleton()
          ) : displayMatches.length > 0 ? (
            <div className="space-y-4">
              {(() => {
                const { upcomingMatches, completedMatches, myMatchesList } = partitionFeedMatches({
                  myAllMatches,
                  tournamentFilter,
                  activeTournamentId,
                  searchQuery,
                  displayMatches,
                  liveMatchIds,
                });

                const renderCard = (match: any, i: number) => {
                  const p1 = match.player1;
                  const p2 = match.player2;
                  const isP1Winner = winningSide(match) === 1;

                  let upsetDiff = 0;
                  if (
                    match.elo_change_p1 !== undefined &&
                    match.elo_change_p2 !== undefined &&
                    p1 && p2
                  ) {
                    const eloDiff = p1.elo_rating - p2.elo_rating;
                    if (
                      (isP1Winner && eloDiff < -150) ||
                      (!isP1Winner && eloDiff > 150)
                    ) {
                      upsetDiff = Math.abs(eloDiff);
                    }
                  }

                  const isMatchOfTheDay = match.id === matchOfTheDayId;
                  const isLiveNow = !match.is_friendly &&
                    (liveMatchIds.has(match.player1_id) || liveMatchIds.has(match.player2_id) ||
                      (match.team1_partner_id && liveMatchIds.has(match.team1_partner_id)) ||
                      (match.team2_partner_id && liveMatchIds.has(match.team2_partner_id)));

                  return (
                    <ErrorBoundary key={`eb-${match.id}`}>
                      <MatchListItem
                        key={match.id}
                        match={match}
                        isMatchOfTheDay={isMatchOfTheDay}
                        upsetDiff={upsetDiff}
                        prediction={
                          match.match_code ? (
                            <MatchPredictionCard
                              compact
                              matchId={match.id}
                              t1Label={match.team1_label ?? "TBD"}
                              t2Label={match.team2_label ?? "TBD"}
                              hasStarted={isLiveNow || match.status === 'completed' || match.status === 'walkover'}
                              myPick={picks[match.id]}
                              profileId={ownProfile?.id}
                              onPick={(team) => handlePick(match.id, team)}
                              // Revealed once play starts (the poll's own rule), so finished matches too.
                              isResultsRevealed={isLiveNow || match.status === 'completed' || match.status === 'walkover' || !!revealedMatchIds[match.id]}
                              isAdmin={isAdmin}
                              // Finished matches always show results, so there is nothing to toggle.
                              onToggleRevealResults={match.status === 'completed' || match.status === 'walkover' ? undefined : () => handleToggleReveal(match.id)}
                            />
                          ) : null
                        }
                      />
                    </ErrorBoundary>
                  );
                };

                return (
                  <>
                    {activeSubTab === "my-matches" ? (
                      <MyMatchesView
                        route={route}
                        activeTournament={activeTournament}
                        session={session}
                        ownProfile={ownProfile}
                        myMatchesList={myMatchesList}
                        renderCard={renderCard}
                        isGlobalReminderOpen={isGlobalReminderOpen}
                        setIsGlobalReminderOpen={setIsGlobalReminderOpen}
                      />
                    ) : (
                      <MatchStatusTabs
                        upcomingMatches={upcomingMatches}
                        completedMatches={completedMatches}
                        matchStatus={matchStatus}
                        setMatchStatus={setMatchStatus}
                        matchCat={matchCat}
                        setMatchCat={setMatchCat}
                        renderCard={renderCard}
                      />
                    )}
                  </>
                );
              })()}

              {matches.length >= limitCount && (
                <div className="flex justify-center mt-6 pt-4 pb-8">
                  <button
                    onClick={() => setLimitCount((prev) => prev + 50)}
                    className="px-6 py-2.5 bg-muted hover:bg-muted-strong text-soft rounded-full font-bold text-sm transition shadow-sm hover:shadow-md"
                  >
                    Load More Matches
                  </button>
                </div>
              )}
            </div>
          ) : (
            <NoMatchesState activeTournament={activeTournament} timeFilter={timeFilter} setActiveSubTab={setActiveSubTab} />
          )}
        </div>
      )}

      <LiveTabPanels
        activeSubTab={activeSubTab}
        setActiveSubTab={setActiveSubTab}
        loading={loading}
        activeTournamentId={activeTournamentId}
        activeTournament={activeTournament}
        ownProfile={ownProfile}
        route={route}
        session={session}
        isUmpire={isUmpire}
        isAdmin={isAdmin}
        isLiveUmpire={isLiveUmpire}
        isLiveOrganizer={isLiveOrganizer}
        canReferee={canReferee}
      />



    </ThemeScope>
  );
}
