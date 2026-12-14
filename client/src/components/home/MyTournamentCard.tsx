import type { ReactNode } from "react";
import { CalendarClock, ChevronRight, Clock3, MapPin, Swords, Trophy } from "lucide-react";
import { Link } from "wouter";
import { matchPath, tournamentPath } from "@/lib/tournamentRoutes";
import { type MyTournamentSummary } from "@/lib/homeRail";
import { courtLabel, type MatchView } from "@/lib/matchView";
import { MatchCodeChip } from "@/components/checkin/CheckinBits";
import { formatDateTime } from "@/lib/dates";
import { PlayEstimateNote } from "@/components/match/PlayEstimateNote";

/** Check-in slot (components/checkin/PlayerCheckin `useMyTournamentCheckin`). */
export interface MyTournamentCheckinSlot {
  /** "I'm here" / "You're checked in" panel, shown under the header. */
  panel: ReactNode;
  /** Opponent/partner status for a match of this tournament, or null. */
  statusFor: (view: MatchView, compact?: boolean) => ReactNode;
}

function scheduleLabel(view: MatchView): string {
  if (view.state === "live") return "Playing now";
  if (!view.scheduledAt) return "Time not assigned";
  return `Scheduled ${formatDateTime(view.scheduledAt, { year: "never" })}`;
}

function sideContext(view: MatchView, myPlayerId: string) {
  const mine = view.sides[0].playerIds.includes(myPlayerId) ? 0 : 1;
  return { own: view.sides[mine], opponent: view.sides[mine === 0 ? 1 : 0] };
}

function compactMatchLabel(view: MatchView) {
  const event = view.discipline ?? view.categoryLabel;
  return [event, view.roundName, view.court ? courtLabel(view.court) : null].filter(Boolean).join(" · ");
}

export function MyTournamentCard({
  summary,
  myPlayerId,
  tournamentNames,
  checkin,
}: {
  summary: MyTournamentSummary;
  myPlayerId: string;
  tournamentNames: Record<string, string>;
  checkin?: MyTournamentCheckinSlot | null;
}) {
  const { primary, otherMatches } = summary;
  const sides = sideContext(primary, myPlayerId);
  const tournamentName = tournamentNames[primary.tournamentId] ?? "Tournament";
  const discipline = primary.discipline ?? null;
  const primaryStatus = checkin?.statusFor(primary) ?? null;

  return (
    <section aria-label="My tournament" className="mb-3 overflow-hidden rounded-2xl bg-hero text-hero-foreground shadow-lg">
      <div className="flex items-center justify-between gap-3 border-b border-hero-foreground/15 px-4 py-3">
        <div>
          <p className="text-[11px] font-black uppercase tracking-wider text-hero-muted">My tournament</p>
          <h2 id="my-tournament-heading" className="text-base font-black">
            {primary.state === "live" ? "You’re on court" : "Your next match"}
          </h2>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-black ${primary.state === "live" ? "bg-live text-live-foreground" : "bg-hero-accent text-hero-accent-foreground"}`}>
          {scheduleLabel(primary)}
        </span>
      </div>

      {checkin?.panel}

      <div className="space-y-3 p-4">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-bold text-hero-muted">
            <Trophy className="h-3.5 w-3.5" aria-hidden /> {tournamentName}
          </p>
          <p className="mt-1 flex items-center justify-between gap-2 text-sm font-black">
            <span className="min-w-0">{compactMatchLabel(primary)}</span>
            <MatchCodeChip code={primary.matchCode} />
          </p>
          {primaryStatus ? null : (
            <>
              <p className="mt-2 text-sm text-hero-muted"><span className="font-bold text-hero-foreground">Your side:</span> {sides.own.label}</p>
              <p className="text-sm text-hero-muted"><span className="font-bold text-hero-foreground">Opponents:</span> {sides.opponent.label}</p>
            </>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-hero-muted">
            <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" aria-hidden /> {scheduleLabel(primary)}</span>
            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden /> {primary.court ? `Court ${primary.court}` : "Court not assigned"}</span>
          </div>
          <PlayEstimateNote view={primary} mine tone="hero" />
        </div>

        {primaryStatus && <div className="space-y-2">{primaryStatus}</div>}

        <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3">
          <Link href={matchPath(primary.tournamentId, primary.id)} className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-hero-accent px-3 text-xs font-black text-hero-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground">
            <Swords className="h-4 w-4" aria-hidden /> Open match
          </Link>
          <Link href={tournamentPath(primary.tournamentId, "draw", { cat: discipline })} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-hero-foreground/25 px-3 text-xs font-black hover:bg-hero-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground">
            View draw
          </Link>
          <Link href={tournamentPath(primary.tournamentId, "schedule", { cat: discipline, court: primary.court })} className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-hero-foreground/25 px-3 text-xs font-black hover:bg-hero-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground">
            <CalendarClock className="h-4 w-4" aria-hidden /> Schedule
          </Link>
        </div>

        {otherMatches.length > 0 && (
          <div className="border-t border-hero-foreground/15 pt-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[11px] font-black uppercase tracking-wider text-hero-muted">Other entries</p>
              <Link href="/my-matches" className="inline-flex min-h-[44px] items-center text-xs font-black text-hero-foreground underline underline-offset-2">
                See all {otherMatches.length + 1}
              </Link>
            </div>
            <ul className="space-y-1">
              {otherMatches.slice(0, 3).map((view) => {
                const status = checkin?.statusFor(view, true) ?? null;
                return (
                  <li key={view.id} className={status ? "space-y-2 pb-2" : undefined}>
                    <Link href={matchPath(view.tournamentId, view.id)} className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg px-2 text-xs hover:bg-hero-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-bold">{compactMatchLabel(view)}</span>
                        {status && <MatchCodeChip code={view.matchCode} />}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-hero-muted">{scheduleLabel(view)} <ChevronRight className="h-3.5 w-3.5" aria-hidden /></span>
                    </Link>
                    {status && <div className="px-2">{status}</div>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
