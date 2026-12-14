import type { ReactNode } from "react";
import type { AuthContextType } from "@/contexts/AuthContext";
import type { LiveTabRoute } from "./types";
import { MyCertificatesCard } from "@/components/tournament/MyCertificatesCard";
import {
  Activity,
  Bell,
} from "lucide-react";
import { MatchSection } from "@/components/tournament/MatchSection";
import { MatchReminderModal } from "@/components/tournament/MatchReminderModal";
import { TournamentNextMatch } from "@/components/tournament/TournamentNextMatch";

interface MyMatchesViewProps {
  route?: LiveTabRoute;
  activeTournament: any;
  session: AuthContextType["session"];
  ownProfile: AuthContextType["profile"];
  myMatchesList: any[];
  renderCard: (match: any, i: number) => ReactNode;
  isGlobalReminderOpen: boolean;
  setIsGlobalReminderOpen: (open: boolean) => void;
}

/** The "My matches" view: next-match card, certificates, own matches and reminders. */
export function MyMatchesView({
  route,
  activeTournament,
  session,
  ownProfile,
  myMatchesList,
  renderCard,
  isGlobalReminderOpen,
  setIsGlobalReminderOpen,
}: MyMatchesViewProps) {
  return (
    <>
      {/* "I am here" check-in + opponent status. On a tournament route the
          same card already sits above the tabs, so it is not repeated. */}
      {!route && activeTournament && session && (
        <TournamentNextMatch tournamentId={activeTournament.id} tournamentName={activeTournament.name} />
      )}
      <MyCertificatesCard tournament={activeTournament} />
      <MatchSection
        title="My Matches"
        icon={<Activity className="w-5 h-5 text-individual" />}
        matches={myMatchesList}
        defaultExpanded={true}
        renderMatchCard={renderCard}
        headerAction={
          <button
            onClick={() => setIsGlobalReminderOpen(true)}
            className="p-1.5 bg-individual/10 hover:bg-individual/20 text-individual rounded-full transition-colors"
            title="Global Match Reminders"
          >
            <Bell className="w-4 h-4" />
          </button>
        }
      />
      {session?.user?.id && (
        <MatchReminderModal
          isOpen={isGlobalReminderOpen}
          onClose={() => setIsGlobalReminderOpen(false)}
          userId={session.user.id}
          initialGlobalMins={ownProfile?.default_match_reminder_mins}
        />
      )}
    </>
  );
}
