import { Hourglass } from "lucide-react";
import { usePlayEstimate } from "@/hooks/queries/usePlayEstimate";
import { courtLabel, type MatchView } from "@/lib/matchView";
import { formatTime } from "@/lib/dates";
import type { PlayEstimate } from "@/lib/playEstimate";

/** "About 4:20 PM" / "Any minute now" — the headline of an estimate. */
export function estimateHeadline(est: PlayEstimate): string {
  return est.anyMinute ? "Could start any minute now" : `Expected around ${formatTime(est.startAt)}`;
}

/** "2 matches ahead on Court 3 · about 25 min behind schedule". */
export function estimateDetail(est: PlayEstimate, mine: boolean): string {
  const court = courtLabel(est.court);
  const queue =
    est.ahead === 0
      ? `${mine ? "You're" : "This match is"} next on ${court}`
      : `${est.ahead} ${est.ahead === 1 ? "match" : "matches"} ahead on ${court}`;
  return est.lateByMin ? `${queue} · about ${est.lateByMin} min behind schedule` : queue;
}

function basisText(est: PlayEstimate): string {
  return est.basis === "today"
    ? `Based on how long today's matches took (about ${est.matchMinutes} min each). It updates as matches finish.`
    : `Based on the usual length of this format (about ${est.matchMinutes} min). It updates as matches finish.`;
}

/**
 * Start-time estimate for a match waiting on a court. Renders nothing when
 * there's no honest estimate (no court, another day, already playing).
 * `tone="hero"` sits on the Home "My tournament" card.
 */
export function PlayEstimateNote({
  view,
  mine = false,
  tone = "card",
}: {
  view: MatchView;
  mine?: boolean;
  tone?: "card" | "hero";
}) {
  const est = usePlayEstimate(view);
  if (!est) return null;

  if (tone === "hero") {
    return (
      <div className="mt-2 rounded-xl border border-hero-foreground/20 bg-hero-foreground/10 px-3 py-2">
        <p className="flex items-center gap-1.5 text-sm font-black text-hero-foreground">
          <Hourglass className="h-4 w-4 shrink-0" aria-hidden /> {estimateHeadline(est)}
        </p>
        <p className="mt-0.5 text-xs text-hero-muted">{estimateDetail(est, mine)}</p>
        <p className="mt-1 text-[11px] text-hero-muted">{basisText(est)}</p>
      </div>
    );
  }

  return (
    <section aria-label="Expected start" className="bg-card rounded-3xl border border-border shadow-sm px-5 py-4">
      <p className="flex items-center gap-2 text-sm font-black text-foreground">
        <Hourglass className="h-4 w-4 shrink-0 text-primary" aria-hidden /> {estimateHeadline(est)}
      </p>
      <p className="mt-1 text-sm text-soft">{estimateDetail(est, mine)}</p>
      <p className="mt-1 text-xs text-muted-foreground">{basisText(est)}</p>
    </section>
  );
}
