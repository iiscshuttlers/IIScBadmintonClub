import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { toast } from "sonner";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  Share2,
  Timer,
  TrendingUp,
  Trophy,
  Users,
  Zap,
  CalendarDays,
} from "lucide-react";
import { usePageMeta } from "@/hooks/usePageMeta";
import { BackButton } from "@/components/ui/BackButton";
import { SidesVs } from "@/components/match/MatchPrimitives";
import { SeasonAwardsBlock } from "@/components/rankings/SeasonAwardsBlock";
import { useYearInReview } from "@/hooks/queries/useYearInReview";
import { useTournamentRankChanges } from "@/hooks/queries/useTournamentRankChanges";
import { usePlayerNames } from "@/hooks/queries/usePlayerNames";
import { ARCHIVED_TOURNAMENTS } from "@/data/tournamentArchive";
import { fetchRemoteGalleryImages } from "@/lib/galleryStorage";
import { currentYearIST } from "@/lib/dates";
import { displayName, displaySide } from "@/lib/displayName";
import { matchPath, tournamentLink } from "@/lib/tournamentRoutes";
import { formatNumber, getBaseShareUrl } from "@/lib/utils";
import { track } from "@/lib/analytics";
import {
  FIRST_REVIEW_YEAR,
  archiveEventsForYear,
  buildYearViews,
  computeYearInReview,
  parseReviewYear,
  photoThumbUrl,
  reviewDateText,
  yearReviewPath,
  type MatchHighlight,
  type ReviewSide,
  type YearInReview,
} from "@/lib/yearInReview";

/**
 * The club's year in review (/club/review/:year): headline numbers, the
 * year's tournaments, season awards, champions, upsets, ranking climbers,
 * busiest players, the longest match and a few photos. Public; every block
 * hides when it has nothing to show. Admins pick the Spirit award here.
 */
export default function ClubYearReview() {
  const params = useParams<{ year?: string }>();
  const year = parseReviewYear(params.year);
  const current = currentYearIST();

  usePageMeta({
    title: `${year} in review`,
    description: `IISc Badminton Club's ${year} in review: tournaments, season awards, champions, upsets and ranking climbers.`,
  });

  const q = useYearInReview(year);
  const rankChanges = useTournamentRankChanges("overall");
  // Same query as the Gallery tab, so the cache is shared.
  const gallery = useQuery({ queryKey: ["gallery-remote-photos"], queryFn: fetchRemoteGalleryImages, staleTime: 5 * 60_000 });

  const review = useMemo<YearInReview | null>(() => {
    if (!q.data) return null;
    return computeYearInReview({
      year,
      tournaments: q.data.tournaments,
      archive: archiveEventsForYear(ARCHIVED_TOURNAMENTS, year, q.data.tournaments),
      views: buildYearViews(q.data.rows, q.data.participants),
      teamFinals: q.data.teamFinals,
      rankChanges: rankChanges.data ?? [],
      gallery: gallery.data ?? [],
    });
  }, [q.data, year, rankChanges.data, gallery.data]);

  const nameIds = useMemo(
    () => (review ? [...review.climbers.map((c) => c.playerId), ...review.mostMatches.map((p) => p.playerId)] : []),
    [review],
  );
  const namesQ = usePlayerNames(nameIds);
  const names = namesQ.data ?? {};
  // Climbers and busiest players are named by id: show them once the names are in.
  const namesReady = nameIds.length === 0 || namesQ.isSuccess || namesQ.isError;
  const nameOf = (id: string, fallback = "") => displayName(names[id] ?? (fallback || "Player"));
  const awardNameOf = useCallback((id: string) => names[id], [names]);

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <div className="container mx-auto max-w-4xl px-4 pt-3 sm:pt-6 space-y-4">
        <BackButton parent="/club" />

        <section aria-labelledby="review-title" className="overflow-hidden rounded-3xl bg-hero p-5 text-hero-foreground shadow-lg sm:p-8">
          <p className="text-xs font-black uppercase tracking-wider text-hero-muted">IISc Badminton Club</p>
          <h1 id="review-title" className="mt-1 text-3xl font-black leading-tight sm:text-5xl">
            {year} in review
          </h1>
          <p className="mt-2 max-w-xl text-sm text-hero-muted">
            The club&apos;s year in one page: tournaments, season awards, champions, upsets and who climbed the rankings.
          </p>
          {review && !review.empty && <Headline review={review} />}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {review && !review.empty && <ShareReviewButton review={review} />}
            {year - 1 >= FIRST_REVIEW_YEAR && (
              <Link
                href={yearReviewPath(year - 1)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-hero-foreground/25 px-3 text-sm font-black hover:bg-hero-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden /> {year - 1}
              </Link>
            )}
            {year + 1 <= current && (
              <Link
                href={yearReviewPath(year + 1)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-hero-foreground/25 px-3 text-sm font-black hover:bg-hero-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground"
              >
                {year + 1} <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            )}
          </div>
        </section>

        {q.isPending ? (
          <div className="flex justify-center py-10" role="status">
            <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
            <span className="sr-only">Loading the year in review…</span>
          </div>
        ) : !review ? (
          <div role="alert" className="rounded-3xl border border-border bg-card p-6 text-center">
            <p className="font-black">Couldn&apos;t load the year in review</p>
            <button
              type="button"
              onClick={() => void q.refetch()}
              className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground"
            >
              <RefreshCw className="h-4 w-4" aria-hidden /> Retry
            </button>
          </div>
        ) : review.empty ? (
          <div className="rounded-3xl border border-border bg-card p-6 text-center">
            <p className="font-black">
              Nothing recorded for {year}
              {year === current ? " yet" : ""}.
            </p>
            <Link
              href="/tournaments"
              className="mt-3 inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground"
            >
              See tournaments <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        ) : (
          <>
            {review.tournaments.length > 0 && (
              <Block title={`Tournaments of ${year}`} icon={<CalendarDays className="h-4 w-4" aria-hidden />}>
                <ul className="divide-y divide-border">
                  {review.tournaments.map((t) => {
                    const dates = reviewDateText(t);
                    return (
                      <li key={t.id}>
                        <Link
                          href={tournamentLink(t)}
                          className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl px-2 py-2 hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <span className="min-w-0">
                            <span className="block break-words text-sm font-bold">{t.name}</span>
                            {dates && <span className="block text-xs text-muted-foreground">{dates}</span>}
                          </span>
                          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                            {t.matches > 0 && <span className="tabular-nums">{formatNumber(t.matches)} matches</span>}
                            <ChevronRight className="h-4 w-4" aria-hidden />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Block>
            )}

            <SeasonAwardsBlock year={year} climbers={review.climbers} nameOf={awardNameOf} />

            {review.champions.length > 0 && (
              <Block title="Champions" icon={<Trophy className="h-4 w-4 text-gold" aria-hidden />}>
                <div className="space-y-4">
                  {review.champions.map(({ tournament, rows }) => (
                    <div key={tournament.id}>
                      <h3 className="text-sm font-black">
                        <Link href={tournamentLink(tournament)} className="inline-flex min-h-[44px] items-center break-words hover:text-primary hover:underline underline-offset-2">
                          {tournament.name}
                        </Link>
                      </h3>
                      <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {rows.map((r) => {
                          const body = (
                            <>
                              <span className="block text-[11px] font-black uppercase tracking-wider text-muted-foreground">{r.category}</span>
                              <span className="mt-1 flex items-start gap-1.5">
                                <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
                                <span className="min-w-0 break-words text-sm font-black text-foreground">
                                  {displaySide(r.winner.label)}
                                  <span className="sr-only"> (champion)</span>
                                </span>
                              </span>
                              {r.runnerUp && (
                                <span className="mt-0.5 block break-words pl-[22px] text-xs text-muted-foreground">
                                  Runner-up: {displaySide(r.runnerUp.label)}
                                  {r.walkover ? " (walkover)" : ""}
                                </span>
                              )}
                            </>
                          );
                          return (
                            <li key={r.key}>
                              {r.matchId ? (
                                <Link
                                  href={matchPath(tournament.id, r.matchId)}
                                  className="block min-h-[44px] rounded-2xl border border-border bg-background/60 p-3 hover:border-primary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                  {body}
                                </Link>
                              ) : (
                                <div className="rounded-2xl border border-border bg-background/60 p-3">{body}</div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              </Block>
            )}

            {review.upsets.length > 0 && (
              <Block
                title="Biggest upsets"
                icon={<Zap className="h-4 w-4 text-primary" aria-hidden />}
                note="An upset is a top-20 seed losing to an unseeded or lower-seeded player or pair. Walkovers and byes don't count."
              >
                <ol className="space-y-1.5">
                  {review.upsets.map((u) => (
                    <li key={u.matchId}>
                      <Link
                        href={matchPath(u.tournamentId, u.matchId)}
                        className="block min-h-[44px] rounded-xl px-2 py-2 hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span className="block break-words text-sm">
                          <UpsetSide side={u.sides[u.winner]} won />
                          <span className="text-muted-foreground"> beat </span>
                          <UpsetSide side={u.sides[u.winner === 0 ? 1 : 0]} won={false} />
                        </span>
                        <span className="block text-xs text-muted-foreground">{[u.tournamentName, u.detail].filter(Boolean).join(" · ")}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </Block>
            )}

            {namesReady && review.climbers.length > 0 && (
              <Block
                title="Biggest climbers"
                icon={<TrendingUp className="h-4 w-4 text-success" aria-hidden />}
                note="Overall club ranking before the year's first rated tournament, against the ranking after its last."
              >
                <ol className="divide-y divide-border">
                  {review.climbers.map((c) => (
                    <li key={c.playerId} className="flex min-h-[44px] items-center justify-between gap-3 py-2">
                      <Link href={`/player/${c.playerId}`} className="inline-flex min-h-[44px] min-w-0 items-center break-words text-sm font-bold hover:text-primary hover:underline underline-offset-2">
                        {nameOf(c.playerId)}
                      </Link>
                      <span className="flex shrink-0 items-center gap-3 text-sm tabular-nums">
                        <span className="text-muted-foreground">
                          #{c.from} → <span className="font-black text-foreground">#{c.to}</span>
                        </span>
                        <span className="font-black text-success">
                          <span aria-hidden>▲{c.up}</span>
                          <span className="sr-only">
                            up {c.up} {c.up === 1 ? "place" : "places"}
                          </span>
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              </Block>
            )}

            {((namesReady && review.mostMatches.length > 0) || review.longestMatches.length > 0) && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {namesReady && review.mostMatches.length > 0 && (
                  <Block title="Most matches played" icon={<Users className="h-4 w-4 text-primary" aria-hidden />}>
                    <ol className="divide-y divide-border">
                      {review.mostMatches.map((p) => (
                        <li key={p.playerId} className="flex min-h-[44px] items-center justify-between gap-3 py-2">
                          <Link href={`/player/${p.playerId}`} className="inline-flex min-h-[44px] min-w-0 items-center break-words text-sm font-bold hover:text-primary hover:underline underline-offset-2">
                            {nameOf(p.playerId, p.fallbackName)}
                          </Link>
                          <span className="shrink-0 text-right">
                            <span className="block text-base font-black tabular-nums text-primary">
                              {p.matches} <span className="text-xs font-semibold text-muted-foreground">matches</span>
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              {p.wins} {p.wins === 1 ? "win" : "wins"}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  </Block>
                )}
                {review.longestMatches.length > 0 && (
                  <Block
                    title="Longest match"
                    icon={<Timer className="h-4 w-4 text-primary" aria-hidden />}
                    note="From the recorded start and finish times."
                  >
                    <ol className="space-y-1.5">
                      {review.longestMatches.map((mh) => (
                        <MatchLine key={mh.matchId} match={mh} value={`${mh.value} min`} />
                      ))}
                    </ol>
                  </Block>
                )}
              </div>
            )}

            {review.photos.length > 0 && (
              <Block title="Photos" icon={<Camera className="h-4 w-4 text-primary" aria-hidden />}>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {review.photos.map((p) => (
                    <li key={p.url}>
                      <Link
                        href={`/club?tab=gallery&filter=${encodeURIComponent(p.album)}`}
                        className="block overflow-hidden rounded-2xl bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <img
                          src={photoThumbUrl(p.url)}
                          alt={`Photo from ${p.album}`}
                          loading="lazy"
                          decoding="async"
                          className="aspect-square w-full object-cover"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link
                  href="/club?tab=gallery"
                  className="mt-3 inline-flex min-h-[44px] items-center gap-1 text-sm font-black text-primary hover:underline underline-offset-2"
                >
                  See the gallery <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              </Block>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Headline({ review }: { review: YearInReview }) {
  const h = review.headline;
  const items = [
    { label: h.tournaments === 1 ? "Tournament" : "Tournaments", value: h.tournaments },
    { label: h.matches === 1 ? "Match played" : "Matches played", value: h.matches },
    { label: h.players === 1 ? "Player" : "Players", value: h.players },
    { label: h.games === 1 ? "Game" : "Games", value: h.games },
    { label: "Points", value: h.points },
  ].filter((i) => i.value > 0);
  if (items.length === 0) return null;
  return (
    <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((i) => (
        <div key={i.label} className="rounded-2xl bg-hero-foreground/10 p-3">
          <dt className="text-xs font-semibold text-hero-muted">{i.label}</dt>
          <dd className="text-2xl font-black tabular-nums sm:text-3xl">{formatNumber(i.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Block({ title, icon, note, children }: { title: string; icon: ReactNode; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-border bg-card p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-muted-foreground">
        {icon}
        {title}
      </h2>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function UpsetSide({ side, won }: { side: ReviewSide; won: boolean }) {
  return (
    <>
      <span className={won ? "font-black text-foreground" : "font-medium text-soft"}>{displaySide(side.label)}</span>
      <span className="text-xs font-black text-muted-foreground"> {side.seed != null ? `[${side.seed}]` : "(unseeded)"}</span>
    </>
  );
}

function MatchLine({ match, value }: { match: MatchHighlight; value: string }) {
  return (
    <li>
      <Link
        href={matchPath(match.tournamentId, match.matchId)}
        className="flex min-h-[44px] items-start justify-between gap-3 rounded-xl px-2 py-2 hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="min-w-0">
          <span className="block break-words text-sm">
            <SidesVs sides={[displaySide(match.sides[0].label), displaySide(match.sides[1].label)]} winner={match.winner} />
          </span>
          <span className="block text-xs text-muted-foreground">{[match.tournamentName, match.detail].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="shrink-0 text-base font-black tabular-nums text-primary">{value}</span>
      </Link>
    </li>
  );
}

/** Web Share (or the native sheet in the app), else copy the link. */
function ShareReviewButton({ review }: { review: YearInReview }) {
  const [busy, setBusy] = useState(false);
  const share = async () => {
    const url = `${getBaseShareUrl()}${yearReviewPath(review.year)}`;
    const h = review.headline;
    const facts = [
      h.tournaments ? `${h.tournaments} ${h.tournaments === 1 ? "tournament" : "tournaments"}` : "",
      h.matches ? `${formatNumber(h.matches)} matches` : "",
    ].filter(Boolean);
    const title = `IISc Badminton Club: ${review.year} in review`;
    const text = facts.length ? `${title}. ${facts.join(", ")}.` : `${title}.`;
    track("year_review_shared", { year: review.year });
    setBusy(true);
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title, text, url, dialogTitle: "Share the year in review" });
      } else if (navigator.share) {
        await navigator.share({ title, text, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied");
      }
    } catch (err: unknown) {
      // Closing the share sheet is not an error.
      const msg = err instanceof Error ? err.message : String(err ?? "");
      if (!/cancel|abort/i.test(msg)) toast.error("Couldn't share the link");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void share()}
      disabled={busy}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-hero-accent px-4 text-sm font-black text-hero-accent-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground"
    >
      <Share2 className="h-4 w-4" aria-hidden /> Share
    </button>
  );
}
