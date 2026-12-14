import { Link, useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PageHeader } from "@/components/ui/PageHeader";
import { UmpireTab } from "@/components/umpire/UmpireTab";
import { Shield, Swords, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMyOfficialTournamentIds } from "@/hooks/queries/useMyOfficialTournaments";

/**
 * /umpire (and /officiate): the one umpire surface. Umpires who aren't admins
 * land here from /admin, and the admin console's "Umpire Mode" opens it too.
 * It shows the same UmpireTab the tournament page's Umpire tab uses: the
 * active tournament's matches (with check-in, call to court, walkover and
 * direct score entry), live scoring that resumes a match in progress from its
 * live snapshot (or recovers it from the saved score), several matches at
 * once, and recent submissions with the edit window.
 */
export default function OfficiatePage() {
  const [location] = useLocation();
  const { session, profile, isUmpire, isAdmin, isInitializing } = useAuth();
  usePageMeta({
    title: "Umpire",
    description: "Score tournament matches live and manage the matches you officiate.",
  });

  // Club umpires and admins, and anyone who created or officiates a tournament
  // (officials added on a tournament have no club role).
  const officialIds = useMyOfficialTournamentIds();
  const hasClubRole = isUmpire || isAdmin || profile?.role === "master_admin" || profile?.role === "admin" || profile?.role === "umpire";
  const hasAccess = !!session && (hasClubRole || (officialIds.data?.length ?? 0) > 0);
  const header = (subtitle: string) => (
    <PageHeader
      badge="Officials & Umpires"
      badgeIcon={<Shield className="w-3.5 h-3.5 text-primary" />}
      title="Umpire"
      subtitle={subtitle}
      backTo={isAdmin ? "/admin" : "/tournaments"}
    />
  );

  if (isInitializing || (session && !hasClubRole && officialIds.isLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" aria-label="Loading" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-background pb-20">
        {header("Live BWF scoring and the matches you officiate.")}
        <div className="container mx-auto px-4 max-w-xl text-center py-16">
          <div className="p-6 rounded-3xl bg-card border border-border shadow-sm space-y-4">
            <Swords className="w-12 h-12 text-primary mx-auto opacity-80" aria-hidden />
            <h2 className="text-xl font-black text-foreground">Sign In Required</h2>
            <p className="text-sm text-muted-foreground">
              Please sign in with your official or club credentials to access your matches and the live scoring console.
            </p>
            <div className="pt-2">
              <Link href={`/join?return_url=${encodeURIComponent(location || "/umpire")}`}>
                <Button className="font-bold min-h-[44px]">Sign In to Umpire</Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-background pb-20">
        {header("Live BWF scoring and the matches you officiate.")}
        <div className="container mx-auto px-4 max-w-xl text-center py-16">
          <div className="p-6 rounded-3xl bg-card border border-border shadow-sm space-y-4">
            <AlertCircle className="w-12 h-12 text-warning mx-auto opacity-80" aria-hidden />
            <h2 className="text-xl font-black text-foreground">Official Access Required</h2>
            <p className="text-sm text-muted-foreground">
              You aren't an official of any tournament yet. Ask the tournament's organiser to add you as an Umpire or Referee, or ask the club for the umpire role.
            </p>
            <div className="pt-2">
              <Link href="/tournaments">
                <Button variant="outline" className="font-bold min-h-[44px]">Browse Tournaments</Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-20">
      {header("The live tournament's matches, instant court scoring and your recent submissions.")}
      <div className="container mx-auto max-w-5xl px-2 pt-4 sm:px-4">
        <UmpireTab />
      </div>
    </div>
  );
}
