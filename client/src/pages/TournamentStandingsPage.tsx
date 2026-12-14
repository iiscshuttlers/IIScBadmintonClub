import { useEffect, useState } from "react";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePlayers, useAllTournamentMatches } from "@/hooks/usePlayers";
import { useAuth } from "@/contexts/AuthContext";
import { fetchSiteData } from "@/lib/siteData";
import { TournamentStandingsTab } from "@/components/events/TournamentStandingsTab";
import { PageSkeleton } from "@/components/layout/PageSkeleton";
import { PageHeader } from "@/components/ui/PageHeader";
import { Trophy } from "lucide-react";
import { Redirect } from "wouter";

export default function TournamentStandingsPage() {
  usePageMeta({
    title: "Tournament Standings",
    description: "Current standings for tournament matches.",
  });

  const { isAdmin } = useAuth();
  const { data: players = [], isLoading: playersLoading } = usePlayers();
  const { data: tournamentMatches = [], isLoading: matchesLoading } = useAllTournamentMatches();
  
  const [showStandings, setShowStandings] = useState<boolean | null>(null);

  useEffect(() => {
    // Check if standings are enabled in club_settings
    fetchSiteData<any>("club_settings", null)
      .then((data: any) => {
        const isEnabled = !!data?.showTournamentStandings;
        setShowStandings(isEnabled);
      })
      .catch(() => {
        // Fallback to false if missing
        setShowStandings(false);
      });
  }, []);

  if (playersLoading || matchesLoading || showStandings === null) {
    return <PageSkeleton />;
  }

  // Only Admins bypass the toggle. Everyone else gets the public Rankings tab,
  // which ranks the same players (club rank rule) instead of "Coming Soon".
  if (!showStandings && !isAdmin) {
    return <Redirect to="/players?tab=rankings" replace />;
  }

  return (
    <div className="min-h-screen pb-24 lg:pb-8">
      <PageHeader
        badge="Rankings"
        badgeIcon={<Trophy className="w-3.5 h-3.5" />}
        title="Tournament Standings"
        subtitle="Rankings based purely on confirmed tournament matches."
        align="left"
      />
      <div className="container mx-auto px-4 py-6 max-w-5xl">
        <TournamentStandingsTab matches={tournamentMatches} players={players} />
      </div>
    </div>
  );
}
