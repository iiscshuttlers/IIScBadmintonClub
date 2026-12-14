import { formatDate } from "@/lib/dates";
import type { useFeedMatches } from "@/hooks/useFeedMatches";
import type { usePlayerMatches } from "@/hooks/usePlayerMatches";
import { LIVE_STATUSES } from "@/lib/matchView";

/** "12–14 Dec · Gymkhana Courts · Team event · Ranked" — one muted line instead of badges. */
export function tournamentFacts(t: any): string {
  const day = (d: string) => formatDate(d.slice(0, 10), { year: "never" });
  let dates = "";
  if (t?.start_date) dates = day(t.start_date);
  if (t?.end_date && t.end_date.slice(0, 10) !== t.start_date?.slice(0, 10)) dates = dates ? `${dates} – ${day(t.end_date)}` : day(t.end_date);
  return [
    dates,
    t?.venue,
    t?.format_family === "TEAM" ? "Team event" : null,
    t?.counts_for_elo === false ? "Friendly (not ranked)" : "Ranked",
  ].filter(Boolean).join(" · ");
}

/** Placeholder cards while the match feed loads. */
export const renderSkeleton = () => (
  <div className="space-y-4 max-w-3xl mx-auto">
    {[...Array(5)].map((_, i) => (
      <div
        key={i}
        className="bg-card rounded-3xl p-5 border border-border shadow-sm animate-pulse"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-muted" />
            <div className="h-4 w-24 bg-muted rounded" />
          </div>
          <div className="h-6 w-12 bg-muted rounded-full" />
          <div className="flex items-center gap-3">
            <div className="h-4 w-24 bg-muted rounded" />
            <div className="w-10 h-10 rounded-full bg-muted" />
          </div>
        </div>
        <div className="h-3 w-1/3 mx-auto bg-muted rounded" />
      </div>
    ))}
  </div>
);

/**
 * Splits the feed into upcoming and completed matches (live ones are left to
 * LiveScoreSection) and picks the viewer's own matches, filtered and sorted.
 */
export function partitionFeedMatches({
  myAllMatches,
  tournamentFilter,
  activeTournamentId,
  searchQuery,
  displayMatches,
  liveMatchIds,
}: {
  myAllMatches: ReturnType<typeof usePlayerMatches>["matches"];
  tournamentFilter: string;
  activeTournamentId: string | undefined;
  searchQuery: string;
  displayMatches: ReturnType<typeof useFeedMatches>["displayMatches"];
  liveMatchIds: Set<string>;
}) {
  const upcomingMatches: any[] = [];
  const completedMatches: any[] = [];
  let myMatchesList = myAllMatches.filter((m: any) => {
    const tId = tournamentFilter !== "all" ? tournamentFilter : activeTournamentId;
    if (tId) {
      return m.tournament_id === tId;
    }
    return true;
  });

  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    myMatchesList = myMatchesList.filter((m: any) => {
      const p1Name = m.player1?.full_name?.toLowerCase() || "";
      const p2Name = m.player2?.full_name?.toLowerCase() || "";
      const p3Name = m.player3?.full_name?.toLowerCase() || m.partner1?.full_name?.toLowerCase() || "";
      const p4Name = m.player4?.full_name?.toLowerCase() || m.partner2?.full_name?.toLowerCase() || "";
      const t1Label = m.team1_label?.toLowerCase() || "";
      const t2Label = m.team2_label?.toLowerCase() || "";
      const mId = m.id?.toLowerCase() || "";
      const mNumber = m.match_number?.toString().toLowerCase() || "";
      const mFormat = m.format?.toLowerCase() || "";
      const mCategory = m.category?.toLowerCase() || "";
      return (p1Name.includes(q) || p2Name.includes(q) || p3Name.includes(q) || p4Name.includes(q) || t1Label.includes(q) || t2Label.includes(q) || mId.includes(q) || mNumber.includes(q) || mFormat.includes(q) || mCategory.includes(q));
    });
  }

  displayMatches.forEach(match => {
    const isLiveNow = !match.is_friendly &&
      (liveMatchIds.has(match.player1_id) || liveMatchIds.has(match.player2_id) ||
        (match.team1_partner_id && liveMatchIds.has(match.team1_partner_id)) ||
        (match.team2_partner_id && liveMatchIds.has(match.team2_partner_id)));

    if (isLiveNow) {
      // Handled by LiveScoreSection, exclude from here
    } else if (
      match.status === 'scheduled' ||
      match.status === 'pending' ||
      // Tournament rows: status column decides (a live match is not "completed").
      (match.is_friendly === false && LIVE_STATUSES.has(String(match.status ?? '').toLowerCase()))
    ) {
      upcomingMatches.push(match);
    } else {
      completedMatches.push(match);
    }
  });

  myMatchesList.sort((a, b) => {
    const getRank = (m: any) => {
      if (m.status === 'scheduled') return 0;
      if (m.status === 'in_progress') return 0;
      if (m.status === 'pending') return 1;
      return 2;
    };
    const rankA = getRank(a);
    const rankB = getRank(b);
    if (rankA !== rankB) return rankA - rankB;

    if (rankA === 0) {
      if (!a.scheduled_at && !b.scheduled_at) return 0;
      if (!a.scheduled_at) return 1;
      if (!b.scheduled_at) return -1;
      return new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime();
    }

    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  upcomingMatches.sort((a, b) => {
    if (!a.scheduled_at && !b.scheduled_at) return 0;
    if (!a.scheduled_at) return 1;
    if (!b.scheduled_at) return -1;
    return new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime();
  });

  return { upcomingMatches, completedMatches, myMatchesList };
}
