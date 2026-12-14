import { useMemo } from "react";
import { COMPLETED_PAGE_SIZE, useFinishedMatchViews, useOpenMatchViews } from "@/hooks/queries/useMatchViews";
import { useNow } from "@/hooks/queries/useCheckins";
import { estimateStart, type PlayEstimate } from "@/lib/playEstimate";
import type { MatchView } from "@/lib/matchView";

/**
 * Live start-time estimate for a match waiting on a court (lib/playEstimate).
 * Shares its queries with the Match Centre, so a page that shows both loads
 * the tournament's matches once; realtime keeps them fresh.
 */
export function usePlayEstimate(view: MatchView | null | undefined): PlayEstimate | null {
  const eligible = !!view && view.state === "scheduled" && !!view.court;
  const tournamentId = eligible ? view.tournamentId : "";
  const open = useOpenMatchViews(tournamentId);
  const finished = useFinishedMatchViews(tournamentId, { limit: COMPLETED_PAGE_SIZE });
  // The estimate moves as a live match runs on, even without new data.
  const now = useNow(60_000);

  return useMemo(() => {
    if (!eligible || open.status !== "ready") return null;
    // The open list is the freshest copy of this match (court or time may have moved).
    const target = open.views.find((v) => v.id === view.id) ?? view;
    return estimateStart(target, open.views, finished.views, now);
  }, [eligible, open.status, open.views, finished.views, view, now]);
}
