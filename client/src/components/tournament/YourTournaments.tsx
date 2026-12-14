import { useMemo } from "react";
import { Link } from "wouter";
import { BadgeCheck, ChevronRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MyMatchesStrip } from "@/components/tournament/MyMatchesStrip";
import { StatusChip } from "@/components/tournament/StatusChip";
import { TournamentRoleChips } from "@/components/tournament/TournamentRoleChips";
import { usePlayedTournaments } from "@/hooks/queries/useTournamentRecap";
import { isPastStatus } from "@/lib/tournamentHub";
import { tournamentRecapPath } from "@/lib/tournamentRecap";
import { isUuid, tournamentLink, tournamentManagePath, tournamentPath } from "@/lib/tournamentRoutes";
import type { MyRole } from "@/hooks/useMyTournamentRoles";

interface YourTournamentsProps {
  myPlayerId: string | null | undefined;
  /** Every tournament the hub shows; only live/upcoming ones with a role are listed. */
  tournaments: any[];
  myRoles: Map<string, MyRole>;
  isAdmin: boolean;
  /** Opens the entry (registration) sheet for a tournament. */
  onManageEntry: (t: any) => void;
}

const startTime = (t: any) => (t.startDate ? new Date(t.startDate).getTime() : Number.POSITIVE_INFINITY);
/** Finished tournaments checked for a recap (3-5 a year), and how many recap links show. */
const RECAP_CANDIDATES = 12;
const RECAP_LINKS = 2;

/**
 * The signed-in user's corner of the hub: their tournament matches, then the
 * live or upcoming tournaments they organise, officiate or entered, each with
 * its one next step. Finished tournaments stay in Results with a role badge;
 * the latest ones the player played in get a link to their recap.
 * Renders nothing (the card hides itself) when there is nothing to show.
 */
export function YourTournaments({ myPlayerId, tournaments, myRoles, isAdmin, onManageEntry }: YourTournamentsProps) {
  const mine = useMemo(
    () =>
      tournaments
        .filter((t) => myRoles.has(t.id) && !isPastStatus(t.status))
        .sort((a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1) || startTime(a) - startTime(b)),
    [tournaments, myRoles],
  );

  const finished = useMemo(
    () =>
      tournaments
        .filter((t) => isPastStatus(t.status) && isUuid(t.id))
        .sort((a, b) => (b.startDate ? startTime(b) : 0) - (a.startDate ? startTime(a) : 0))
        .slice(0, RECAP_CANDIDATES),
    [tournaments],
  );
  const played = usePlayedTournaments(
    myPlayerId,
    finished.map((t) => t.id as string),
  );
  const recaps = finished.filter((t) => played.data?.includes(t.id)).slice(0, RECAP_LINKS);

  return (
    <section
      aria-label="Your matches and tournaments"
      className="empty:hidden bg-card/60 rounded-3xl border border-border p-4 sm:p-5 shadow-lg divide-y divide-border [&>*:not(:last-child)]:pb-4 [&>*+*]:pt-4"
    >
      <MyMatchesStrip myPlayerId={myPlayerId} limit={3} upcomingOnly />

      {mine.length > 0 && (
        <div>
          <h2 className="flex items-center gap-1.5 mb-2 text-xs font-black text-primary uppercase tracking-wider">
            <BadgeCheck className="w-3.5 h-3.5" aria-hidden="true" /> Your roles
          </h2>
          <ul className="space-y-2">
            {mine.map((t) => {
              const role = myRoles.get(t.id)!;
              const isOrganizer = role.isCreator || role.roles.has("ORGANIZER");
              const officialPanel = role.roles.has("REFEREE") ? "referee" : role.roles.has("UMPIRE") ? "umpire" : null;
              return (
                <li key={t.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-muted/60 border border-border-strong/60">
                  <div className="min-w-0 flex-1">
                    <Link href={tournamentLink(t)} className="block truncate text-sm font-bold text-foreground hover:text-primary">
                      {t.name}
                    </Link>
                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <StatusChip state={t.status} compact />
                      <TournamentRoleChips role={role} />
                    </div>
                  </div>
                  {isOrganizer ? (
                    <Button asChild size="sm" variant="outline" className="shrink-0 border-border-strong">
                      <Link href={tournamentManagePath(t.id)}>Manage</Link>
                    </Button>
                  ) : officialPanel ? (
                    <Button asChild size="sm" variant="outline" className="shrink-0 border-border-strong">
                      <Link href={tournamentPath(t.id, null, { panel: officialPanel })}>Officiate</Link>
                    </Button>
                  ) : role.registration ? (
                    <Button size="sm" variant="outline" className="shrink-0 border-border-strong" onClick={() => onManageEntry(t)}>
                      Your entry
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {recaps.length > 0 && (
        <div>
          <h2 className="flex items-center gap-1.5 mb-2 text-xs font-black text-primary uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Your recaps
          </h2>
          <ul className="space-y-2">
            {recaps.map((t) => (
              <li key={t.id}>
                <Link
                  href={tournamentRecapPath(t.id)}
                  className="flex min-h-[44px] items-center gap-3 p-2.5 rounded-xl bg-muted/60 border border-border-strong/60 hover:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-foreground">{t.name}</span>
                    <span className="block text-xs text-muted-foreground">Your matches, results and certificate</span>
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
