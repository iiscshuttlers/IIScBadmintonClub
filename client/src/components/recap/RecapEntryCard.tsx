import { Link } from "wouter";
import { ChevronRight, Sparkles } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePlayedInTournament } from "@/hooks/queries/useTournamentRecap";
import { tournamentRecapPath } from "@/lib/tournamentRecap";

/**
 * "Your recap" on a finished tournament's results, for a signed-in player
 * who played there. Renders nothing for everyone else.
 */
export function RecapEntryCard({ tournamentId, tournamentName }: { tournamentId: string; tournamentName: string }) {
  const { profile } = useAuth();
  const played = usePlayedInTournament(tournamentId, profile?.id);
  if (!profile?.id || played.data !== true) return null;
  return (
    <Link
      href={tournamentRecapPath(tournamentId)}
      className="flex min-h-[44px] items-center gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-3 hover:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
        <Sparkles className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-black text-foreground">Your recap</span>
        <span className="block text-xs text-muted-foreground">
          Your matches, results and certificate from {tournamentName}, ready to share.
        </span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
