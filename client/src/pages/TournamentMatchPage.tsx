import { useEffect, useMemo, useRef } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, TrendingUp } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { RATED_PLAYER_COLUMNS, previewLine, previewRatingChanges, readRatingConfig, type RatedPlayer } from "@/lib/ratingPreview";
import {
  fetchTournamentMatchByCode,
  fetchTournamentMatchForRoute,
  fetchTournamentSeedRows,
} from "@/services/tournamentService";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useTournamentRoute } from "@/hooks/queries/useTournamentRoute";
import { RouteStatusCard } from "@/pages/TournamentPage";
import { isUuid, matchPath, parseMatchTab, type MatchTab } from "@/lib/tournamentRoutes";
import { fetchVisibleTournamentIdForMatch } from "@/lib/matchRouteVisibility";
import { tournamentReturnRoute } from "@/lib/routeContinuity";
import { BackButton } from "@/components/ui/BackButton";

import { DISCIPLINE_LABELS, buildSeedIndex, toMatchView, type MatchRow, type MatchView } from "@/lib/matchView";
import { MatchSideRow, MatchStatusBadge, scoreSummary } from "@/components/match/MatchPrimitives";
import { ScrollTabs } from "@/components/ui/ScrollTabs";
import { MatchSummaryTab } from "@/components/match/MatchSummaryTab";
import { MatchH2HTab } from "@/components/match/MatchH2HTab";
import { MatchInfoTab } from "@/components/match/MatchInfoTab";
import { MatchPointsTab } from "@/components/match/MatchPointsTab";
import { MatchScoreStats } from "@/components/match/MatchScoreStats";
import { useMatchPointLog } from "@/hooks/queries/useMatchPointLog";
import { MatchWhosHere } from "@/components/checkin/MatchWhosHere";
import { decodePoints, nextServer } from "@/lib/pointLog";
import { MatchStickyHeader } from "@/components/match/MatchStickyHeader";
import { MatchCheersCard } from "@/components/match/MatchCheersCard";
import { formatTime } from "@/lib/dates";
import { PlayEstimateNote } from "@/components/match/PlayEstimateNote";
import { RescheduleRequestPanel } from "@/components/match/RescheduleRequestPanel";
import { MatchOpponentNotes } from "@/components/match/MatchOpponentNotes";
import { MatchVideoCard } from "@/components/match/MatchVideoCard";
import { ScoreReportPanel } from "@/components/match/ScoreReportPanel";
import { useNavigationAuth } from "@/hooks/useNavigationAuth";

interface RouteMatchData {
  match: MatchRow & {
    umpired_by?: string | null;
    scored_by?: string | null;
    points_to_win?: number | null;
    golden_point?: number | null;
    best_of_sets?: number | null;
  };
  seeds: Array<{ category: string | null; player_id: string | null; partner_id: string | null; seed: number | null }>;
  next: { id: string; round_name: string; category: string } | null;
}

async function fetchMatchForRoute(tournamentId: string, matchId: string): Promise<RouteMatchData | null> {
  if (!isUuid(tournamentId) || !isUuid(matchId)) return null;
  const data = await fetchTournamentMatchForRoute(tournamentId, matchId);
  if (!data) return null;
  const match = data as unknown as RouteMatchData["match"];

  const [next, seeds] = await Promise.all([
    match.advances_to_match
      ? fetchTournamentMatchByCode(tournamentId, match.advances_to_match)
      : Promise.resolve(null),
    fetchTournamentSeedRows(tournamentId),
  ]);
  return {
    match,
    seeds: (seeds ?? []) as RouteMatchData["seeds"],
    next: (next as RouteMatchData["next"]) ?? null,
  };
}

const TAB_LABELS: Record<MatchTab, string> = {
  summary: "Summary",
  points: "Stats",
  h2h: "H2H & form",
  info: "Info",
};

/**
 * Stable match detail page (WP5 route, WP6 shared presentation), with
 * Cricbuzz/FotMob-style sub-tabs: `/tournaments/:tid/matches/:mid/:mtab?`.
 * No tab (or an unknown one) is Summary, so older links keep working.
 */
export default function TournamentMatchPage() {
  const [, params] = useRoute<{ id: string; matchId: string; mtab?: string }>("/tournaments/:id/matches/:matchId/:mtab?");
  const tournamentId = params?.id ?? "";
  const matchId = params?.matchId ?? "";
  const requestedTab = parseMatchTab(params?.mtab);

  // The parent tournament is loaded first so a match of a hidden draft is
  // reported as not found even if match rows were readable.
  const tState = useTournamentRoute(tournamentId);
  const mQuery = useQuery({
    // "tournament_matches" prefix: refreshed by RealtimeProvider on change.
    queryKey: ["tournament_matches", tournamentId, "match-route", matchId],
    queryFn: () => fetchMatchForRoute(tournamentId, matchId),
    enabled: tState.kind === "ready",
    retry: 1,
    staleTime: 15_000,
    refetchInterval: 60_000,
  });

  const pointLog = useMatchPointLog(tournamentId, matchId, tState.kind === "ready");
  const { myPlayerId } = useNavigationAuth();
  const scoreCardRef = useRef<HTMLElement>(null);
  const rallies = useMemo(() => decodePoints(pointLog.data?.points), [pointLog.data?.points]);
  const view: MatchView | null = mQuery.data ? toMatchView(mQuery.data.match, buildSeedIndex(mQuery.data.seeds)) : null;
  usePageMeta({
    title: view ? `${view.sides[0].label} vs ${view.sides[1].label}` : "Match",
    description: view ? `${view.categoryLabel} · ${view.roundName}` : "Tournament match",
  });

  if (tState.kind === "loading") return <RouteStatusCard kind="loading" />;
  if (tState.kind === "not_found") return <RouteStatusCard kind="not_found" title="Match not found" message="This match doesn't exist or isn't visible to you." />;
  if (tState.kind === "error") return <RouteStatusCard kind="error" title="Couldn't load this match" onRetry={tState.retry} />;
  if (mQuery.isPending) return <RouteStatusCard kind="loading" />;
  if (mQuery.data === undefined)
    return <RouteStatusCard kind="error" title="Couldn't load this match" onRetry={() => void mQuery.refetch()} />;
  if (mQuery.data === null || !view)
    return <RouteStatusCard kind="not_found" title="Match not found" message="This match doesn't exist or isn't part of this tournament." />;

  const { next, match } = mQuery.data;
  const t = tState.tournament;
  const summary = scoreSummary(view);
  // Whoever won the last rally serves next; only meaningful while live.
  const serving = view.state === "live" ? nextServer(rallies) : null;
  const lastUpdated = mQuery.dataUpdatedAt ? formatTime(mQuery.dataUpdatedAt) : null;
  const isMine = !!myPlayerId && view.sides.some((s) => s.playerIds.includes(myPlayerId));

  // Stats (route key "points"): the full point-by-point view when a stored
  // log exists, otherwise stats from the game scores. No scores at all (not
  // started, or a walkover) means no tab, never an empty one.
  const hasPoints = !!pointLog.data && pointLog.data.pointCount > 0;
  const hasScores = view.games.length > 0;
  const tabs: MatchTab[] = hasPoints || hasScores ? ["summary", "points", "h2h", "info"] : ["summary", "h2h", "info"];
  const tab: MatchTab = tabs.includes(requestedTab) ? requestedTab : "summary";

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="container mx-auto px-4 max-w-2xl pt-5 space-y-4">
        {/* Back = the screen you came from (another match, a profile, the
            feed); the name is the way up to the tournament view you left. */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 min-w-0 text-sm font-black">
          <BackButton
            parent={tournamentReturnRoute(t.id)}
            className="inline-flex items-center gap-1.5 shrink-0 text-soft hover:text-primary transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden /> Back
          </BackButton>
          <span aria-hidden className="text-muted-foreground">·</span>
          <Link
            href={tournamentReturnRoute(t.id)}
            className="truncate text-muted-foreground hover:text-primary transition-colors"
          >
            {t.name}
          </Link>
        </nav>

        <article ref={scoreCardRef} className="bg-card rounded-3xl border border-border shadow-sm p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-wider text-muted-foreground">
            <span>{view.discipline ? `${view.discipline} · ${DISCIPLINE_LABELS[view.discipline]}` : view.categoryLabel}</span>
            {view.roundName && <span>· {view.roundName}</span>}
            {view.rubberLabel && <span>· {view.rubberLabel}</span>}
            <span className="ml-auto normal-case tracking-normal">
              <MatchStatusBadge view={view} />
            </span>
          </div>

          <h1 className="sr-only">
            {view.sides[0].label} versus {view.sides[1].label}
          </h1>
          <div className="mt-4 divide-y divide-border text-base">
            <MatchSideRow side={view.sides[0]} index={0} view={view} serving={serving === 1} />
            <MatchSideRow side={view.sides[1]} index={1} view={view} serving={serving === 2} />
          </div>
          {summary && <p className="sr-only">Score: {summary}</p>}
          {view.scoreText && <p className="mt-2 font-mono text-sm tabular-nums">{view.scoreText}</p>}

          <p className="mt-3 text-xs text-muted-foreground" role="status" aria-live="polite">
            {mQuery.isError
              ? "Couldn't refresh. Showing the last result confirmed by the server."
              : lastUpdated
                ? `Confirmed by server at ${lastUpdated}.`
                : null}
          </p>
        </article>
        <MatchStickyHeader view={view} watch={scoreCardRef} serving={serving} />
        <MatchCheersCard view={view} tournament={t} />

        {/* About when this match starts, from its court's queue (scheduled matches only). */}
        <PlayEstimateNote view={view} mine={isMine} />

        {/* Rated tournaments: about how much each side's rating would move. */}
        <RatingPreviewCard match={match} view={view} countsForRating={t.counts_for_elo === true} />

        {/* Players ask to move a scheduled match; organisers/referees decide. */}
        <RescheduleRequestPanel view={view} tournament={t} myPlayerId={myPlayerId} />

        {/* Players in this match: their private notes on their opponents (read-only). */}
        <MatchOpponentNotes view={view} myPlayerId={myPlayerId} />

        {/* The match's YouTube video, and linking one for managers. */}
        <MatchVideoCard view={view} tournamentId={t.id} tournamentName={t.name} />

        {/* Check-in: who is here and when they were called (signed-in only). */}
        <MatchWhosHere tournamentId={t.id} matchId={view.id} />

        <ScrollTabs
          label="Match sections"
          activeKey={tab}
          tabs={tabs.map((k) => ({ key: k, label: TAB_LABELS[k], href: matchPath(t.id, view.id, k) }))}
        />

        <section
          aria-label={TAB_LABELS[tab]}
          className="bg-card rounded-3xl border border-border shadow-sm p-5 sm:p-6"
        >
          {tab === "summary" && <MatchSummaryTab view={view} tournamentName={t.name} next={next} />}
          {tab === "points" &&
            (hasPoints && pointLog.data ? (
              <MatchPointsTab
                view={view}
                log={pointLog.data}
                rules={{
                  pointsToWin: match.points_to_win ?? 21,
                  goldenPoint: match.golden_point ?? 30,
                  bestOf: match.best_of_sets ?? 3,
                }}
              />
            ) : pointLog.isPending ? (
              <p className="mt-4 text-sm text-muted-foreground" role="status">
                Loading stats…
              </p>
            ) : (
              <MatchScoreStats view={view} pointsToWin={match.points_to_win ?? 21} />
            ))}
          {tab === "h2h" && <MatchH2HTab view={view} />}
          {tab === "info" && (
            <MatchInfoTab
              view={view}
              tournament={{ id: t.id, name: t.name }}
              next={next}
              officials={{ umpiredBy: match.umpired_by ?? null, scoredBy: match.scored_by ?? null }}
            />
          )}
        </section>

        {/* Finished matches: "Score looks wrong?" and the officials' open reports. */}
        <ScoreReportPanel view={view} tournamentId={t.id} myPlayerId={myPlayerId} />
      </div>
    </div>
  );
}

/** Players' ratings and the club's rating settings (site_data elo_config). */
async function fetchRatingPreviewData(ids: string[]): Promise<{ players: RatedPlayer[]; config: unknown }> {
  const [players, cfg] = await Promise.all([
    supabase.from("players").select(RATED_PLAYER_COLUMNS).in("id", ids),
    supabase.from("site_data").select("value").eq("key", "elo_config").maybeSingle(),
  ]);
  if (players.error) throw players.error;
  // Settings missing or unreadable: the server's defaults apply.
  return { players: (players.data ?? []) as RatedPlayer[], config: cfg.error ? null : (cfg.data?.value ?? null) };
}

const PREVIEW_STATES = new Set(["unscheduled", "scheduled", "live"]);

/**
 * "Win: about +X · Lose: about −Y" per side, for matches not yet decided in
 * tournaments that count for rating. Hidden for No-ELO tournaments, byes and
 * sides still to be decided.
 */
function RatingPreviewCard({
  match,
  view,
  countsForRating,
}: {
  match: RouteMatchData["match"];
  view: MatchView;
  countsForRating: boolean;
}) {
  const ids = [match.player1_id, match.player3_id, match.player2_id, match.player4_id].filter((x): x is string => !!x);
  const show =
    countsForRating &&
    PREVIEW_STATES.has(view.state) &&
    !!match.player1_id &&
    !!match.player2_id &&
    !view.sides.some((s) => s.isBye || s.isTbd);
  const q = useQuery({
    queryKey: ["rating-preview", match.id, ids.join(",")],
    queryFn: () => fetchRatingPreviewData(ids),
    enabled: show,
    staleTime: 5 * 60_000,
  });
  if (!show || !q.data) return null;
  const preview = previewRatingChanges({
    category: match.category,
    sides: [
      { playerId: match.player1_id, partnerId: match.player3_id },
      { playerId: match.player2_id, partnerId: match.player4_id },
    ],
    players: q.data.players,
    config: readRatingConfig(q.data.config),
  });
  if (!preview) return null;

  return (
    <section aria-label="Rating at stake" className="bg-card rounded-3xl border border-border shadow-sm px-5 py-4" data-testid="rating-preview">
      <p className="flex items-center gap-2 text-sm font-black text-foreground">
        <TrendingUp className="h-4 w-4 shrink-0 text-primary" aria-hidden /> Rating at stake
      </p>
      <ul className="mt-2 space-y-2">
        {view.sides.map((side, i) => (
          <li key={i} className="min-w-0">
            <span className="block truncate text-sm font-bold text-foreground">{side.label}</span>
            <span className="block text-xs text-soft tabular-nums">{previewLine(preview[i])}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Beating a higher-rated side earns more, and newer players move faster. A three-game or one-sided result moves ratings a little more.
      </p>
    </section>
  );
}

/** `/matches/:matchId` → canonical match URL. */
export function MatchShortRedirect() {
  const [, params] = useRoute<{ matchId: string }>("/matches/:matchId");
  const [, navigate] = useLocation();
  const matchId = params?.matchId ?? "";
  const q = useQuery({
    queryKey: ["match-short-route", matchId],
    queryFn: () => fetchVisibleTournamentIdForMatch(matchId),
    retry: 1,
  });

  useEffect(() => {
    if (q.data) navigate(matchPath(q.data, matchId), { replace: true });
  }, [q.data, matchId, navigate]);

  if (q.isPending || q.data) return <RouteStatusCard kind="loading" />;
  if (q.data === undefined) return <RouteStatusCard kind="error" title="Couldn't load this match" onRetry={() => void q.refetch()} />;
  return <RouteStatusCard kind="not_found" title="Match not found" message="This match doesn't exist or isn't visible to you." />;
}
