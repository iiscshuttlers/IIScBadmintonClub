import { Link } from "wouter";
import { CheckCircle2, Zap } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useMyRegistration, useRegistrationWindows } from "@/hooks/useRegistration";
import { isRegistrationFlagOn } from "@/services/tournament/registrationEntries";
import { myEntryPath } from "@/lib/tournamentRoutes";
import { CLUB_NIGHT_CATEGORY_LABELS } from "@/lib/clubNight";
import type { RegistrationTournament } from "@/types/registration";

/**
 * "Join tonight's Club Night" for signed-in members on a Club Night's
 * tournament page, while entries are open. Once they're in it says so.
 * Renders nothing for other tournaments, signed-out visitors, or before the
 * club_night column exists (the flag is then never true).
 */
export function ClubNightJoinCall({ tournament }: { tournament: RegistrationTournament & { club_night?: boolean | null } }) {
  const { session, profile } = useAuth();
  const playerId = profile?.id ?? session?.user?.id ?? null;
  const isClubNight = tournament.club_night === true && isRegistrationFlagOn(tournament);
  const windows = useRegistrationWindows(isClubNight ? tournament : null);
  const { data: mine } = useMyRegistration(isClubNight && playerId ? tournament : null, playerId);

  if (!isClubNight || !session) return null;
  const open = (tournament.categories ?? []).filter((c) => windows[c]?.canEdit);
  const myCats = (mine?.entries ?? []).map((e) => e.category);

  if (myCats.length > 0) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-success/40 bg-success/10 p-3" role="status" data-testid="club-night-joined">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden />
        <p className="min-w-0 flex-1 text-sm font-bold text-foreground">
          You're in tonight's Club Night: {myCats.map((c) => CLUB_NIGHT_CATEGORY_LABELS[c] ?? c).join(", ")}. The draw is made at the venue.
        </p>
        {open.length > 0 && (
          <Link href={myEntryPath(tournament.id)} className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl border border-border-strong bg-card px-3 text-sm font-bold text-foreground">
            Change
          </Link>
        )}
      </div>
    );
  }
  if (open.length === 0) return null;

  return (
    <Link
      href={myEntryPath(tournament.id)}
      className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-primary p-3 text-primary-foreground shadow-lg shadow-primary/20"
      data-testid="club-night-join"
    >
      <Zap className="h-6 w-6 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-black">Join tonight's Club Night</span>
        <span className="block truncate text-xs font-bold opacity-90">
          {open.map((c) => CLUB_NIGHT_CATEGORY_LABELS[c] ?? c).join(" · ")}. Doubles: come alone, you'll be paired.
        </span>
      </span>
    </Link>
  );
}
