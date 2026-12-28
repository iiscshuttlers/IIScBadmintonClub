import type { AuthContextType } from "@/contexts/AuthContext";
import type { LiveSubTab } from "@/lib/tournamentRoutes";
import type { LiveTabRoute } from "./types";
import {
  Trophy,
  LayoutList,
  Calendar,
  Swords,
  Gavel,
} from "lucide-react";
import { LiveBracketsSection } from "@/components/events/LiveBracketsSection";
import { PollsSection } from "@/components/feed/PollsSection";
import { LiveMatchSchedule } from "@/components/events/LiveMatchSchedule";
import { TeamStandingsTable } from "@/components/events/TeamStandingsTable";
import { TeamTiesSection } from "@/components/events/TeamTiesSection";
import { UmpireTab } from "@/components/umpire/UmpireTab";
import { OrganizerDashboard } from "@/components/events/OrganizerDashboard";
import { LayoutDashboard } from "lucide-react";
import { RefereeDashboard } from "@/components/tournament/RefereeDashboard";
import { DrawCheckPanel } from "@/components/tournament/DrawCheckPanel";

interface LiveTabPanelsProps {
  activeSubTab: LiveSubTab;
  setActiveSubTab: (sub: LiveSubTab) => void;
  loading: boolean;
  activeTournamentId: string | undefined;
  activeTournament: any;
  ownProfile: AuthContextType["profile"];
  route?: LiveTabRoute;
  session: AuthContextType["session"];
  isUmpire: boolean;
  isAdmin: boolean;
  isLiveUmpire: boolean;
  isLiveOrganizer: boolean;
  canReferee: boolean;
}

/** Schedule, Polls, Brackets, Points table and Ties tabs, plus the Umpire / Referee / Organiser panels. */
export function LiveTabPanels({
  activeSubTab,
  setActiveSubTab,
  loading,
  activeTournamentId,
  activeTournament,
  ownProfile,
  route,
  session,
  isUmpire,
  isAdmin,
  isLiveUmpire,
  isLiveOrganizer,
  canReferee,
}: LiveTabPanelsProps) {
  return (
    <>
      {/* Schedule Tab */}
      {activeSubTab === "schedule" && (
        <div className="mb-6 bg-card rounded-3xl p-5 border border-border shadow-sm">
          <h2 className="font-black text-lg mb-4 text-foreground">Match Schedule</h2>
          {activeTournamentId ? (
            <LiveMatchSchedule tournamentId={activeTournamentId} playerName={ownProfile?.full_name || null} />
          ) : (
            <div className="text-center py-10 text-muted-foreground">
              <Calendar className="w-10 h-10 text-faint mx-auto mb-2" />
              <p className="font-bold text-sm">No tournament schedule available.</p>
            </div>
          )}
        </div>
      )}

      {/* 3. Polls */}
      {!loading && activeSubTab === "polls" && (
        <div className="mb-6">
          <PollsSection tournamentId={activeTournamentId} />
        </div>
      )}

      {/* 4. Brackets */}
      {!loading && activeSubTab === "brackets" && (
        <div className="mb-6 bg-card rounded-3xl p-4 sm:p-5 border border-border shadow-sm">
          {activeTournamentId ? (
            <LiveBracketsSection tournamentId={activeTournamentId} showBrackets={true} />
          ) : (
            <div className="text-center py-10 text-muted-foreground">
              <LayoutList className="w-10 h-10 text-faint mx-auto mb-2" />
              <p className="font-bold text-sm">No brackets available.</p>
            </div>
          )}
          {activeTournamentId && <DrawCheckPanel tournamentId={activeTournamentId} />}
        </div>
      )}

      {/* 5. Points Table / Standings */}
      {!loading && activeSubTab === "standings" && (
        <div className="mb-6">
          {activeTournament && activeTournament.format_family !== "TEAM" ? (
            <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm p-6">
              <div className="w-16 h-16 bg-gold/15 rounded-full flex items-center justify-center mx-auto mb-4 border border-gold/30">
                <Trophy className="w-8 h-8 text-gold" />
              </div>
              <h3 className="text-lg font-black text-soft mb-1">
                Points Table Not Available
              </h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Points tables and league standings are only available for <strong>Team Tournaments</strong>.
                {activeTournament?.name ? ` "${activeTournament.name}"` : " This event"} is an individual (open event) tournament where players advance via knockout brackets.
              </p>
              <div className="mt-5 flex justify-center gap-3">
                <button
                  onClick={() => setActiveSubTab("brackets")}
                  className="px-4 py-2 bg-primary text-primary-foreground font-bold text-xs rounded-full shadow-sm hover:opacity-90 transition"
                >
                  View Draw & Brackets
                </button>
                <button
                  onClick={() => setActiveSubTab("matches")}
                  className="px-4 py-2 bg-muted text-soft font-bold text-xs rounded-full hover:bg-muted-strong transition"
                >
                  View Matches
                </button>
              </div>
            </div>
          ) : activeTournamentId ? (
            <TeamStandingsTable tournamentId={activeTournamentId} tournament={activeTournament} />
          ) : (
            <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm">
              <Trophy className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="text-lg font-black text-soft">No Standings Available</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
                No active team tournament is selected.
              </p>
            </div>
          )}
        </div>
      )}

      {/* 6. Team Ties & Lineups */}
      {!loading && activeSubTab === "ties" && (
        <div className="mb-6">
          {route && activeTournamentId && (
            <div className="mb-6">
              <TeamStandingsTable tournamentId={activeTournamentId} tournament={activeTournament} />
            </div>
          )}
          {activeTournamentId ? (
            <TeamTiesSection tournamentId={activeTournamentId} tournament={activeTournament} />
          ) : (
            <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm p-6">
              <Swords className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="text-lg font-black text-soft">No Team Tournament Selected</h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                Select an active team tournament to view fixtures, playing orders, and lineups.
              </p>
            </div>
          )}
        </div>
      )}

      {(isUmpire || isAdmin || isLiveUmpire || isLiveOrganizer || canReferee || activeTournament?.created_by === session?.user?.id) && activeSubTab === "umpire" && (
        <div className="mb-6">
          <UmpireTab tournamentId={activeTournament?.id} tournament={activeTournament} />
        </div>
      )}

      {canReferee && activeSubTab === "referee" && (
        <div className="mb-6">
          {activeTournamentId ? (
            <RefereeDashboard tournament={activeTournament} />
          ) : (
            <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm p-6">
              <Gavel className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="text-lg font-black text-soft">No Tournament Selected</h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                Select an active tournament to oversee its matches.
              </p>
            </div>
          )}
        </div>
      )}

      {(isAdmin || isLiveOrganizer || activeTournament?.created_by === session?.user?.id) && activeSubTab === "organizer" && (
        <div className="mb-6">
          {activeTournamentId ? (
            <OrganizerDashboard
              tournamentId={activeTournamentId}
              tournament={activeTournament}
            />
          ) : (
            <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm p-6">
              <LayoutDashboard className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="text-lg font-black text-soft">No Tournament Selected</h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                Select an active tournament to view the Organizer command dashboard.
              </p>
            </div>
          )}
        </div>
      )}
    </>
  );
}
