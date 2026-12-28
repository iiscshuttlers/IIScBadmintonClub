import { useMemo, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { Award, ChevronRight, Loader2, PlaySquare, RefreshCw, Trophy } from "lucide-react";
import { usePageMeta } from "@/hooks/usePageMeta";
import { BackButton } from "@/components/ui/BackButton";
import { Avatar } from "@/components/ui/Avatar";
import { CertificateDialog } from "@/components/tournament/CertificateDialog";
import { ShareRecapButton } from "@/components/recap/ShareRecapButton";
import { TournamentSponsorStrip } from "@/components/sponsors/SponsorStrip";
import { useAuth } from "@/contexts/AuthContext";
import { useTournamentRecap } from "@/hooks/queries/useTournamentRecap";
import { useTournamentRankChanges } from "@/hooks/queries/useTournamentRankChanges";
import type { CertificateInput } from "@/lib/certificate";
import { formatDateRange } from "@/lib/dates";
import { displayName, displaySide } from "@/lib/displayName";
import { youTubeThumbnail, youTubeWatchUrl } from "@/lib/matchVideo";
import { SEASON_POINTS, SEASON_POINTS_EXPLAINER, seasonRacePath, type EventPoints } from "@/lib/seasonRace";
import {
  buildTournamentRecap,
  parseRecapPlayer,
  partnerFrom,
  recapHeadline,
  type EventFinish,
  type RecapEvent,
  type RecapMatch,
  type TournamentRecap,
} from "@/lib/tournamentRecap";
import { isUuid, matchPath, tournamentPath } from "@/lib/tournamentRoutes";
import { cn } from "@/lib/utils";

/**
 * "Your tournament" recap (/tournaments/:id/recap, optional ?player=<id>):
 * one player's matches with scores and W/L, best finish per event, season
 * points earned there, rank change (rated tournaments), certificate for a
 * winner or runner-up, match videos and Share. Signed in, it defaults to the
 * member's own recap; a shared ?player= link works signed out too.
 */
export default function TournamentRecapPage() {
  const params = useParams<{ id?: string }>();
  const id = params.id ?? "";
  const search = useSearch();
  const fromUrl = parseRecapPlayer(search);
  const { profile, isInitializing } = useAuth();
  const playerId = fromUrl ?? profile?.id ?? null;
  const isOwn = !!profile?.id && playerId === profile.id;

  const q = useTournamentRecap(id, playerId);
  const tournament = q.data?.tournament ?? null;
  const player = q.data?.player ?? null;
  const rankChanges = useTournamentRankChanges("overall", !!tournament);
  const [certificate, setCertificate] = useState<CertificateInput | null>(null);

  const recap = useMemo<TournamentRecap | null>(() => {
    if (!tournament || !playerId || !q.data) return null;
    return buildTournamentRecap({ tournament, rows: q.data.rows, playerId, rankChanges: rankChanges.data ?? [] });
  }, [tournament, playerId, q.data, rankChanges.data]);

  const name = player ? displayName(player.full_name) : "";
  usePageMeta({
    title: tournament ? `${name ? `${name}: ` : ""}${tournament.name} recap` : "Tournament recap",
    description: tournament
      ? `${name || "A player"}'s matches, results and season points from ${tournament.name}.`
      : "A player's matches and results from a club tournament.",
  });

  const back = isUuid(id) ? tournamentPath(id, "results") : "/tournaments";

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <div className="container mx-auto max-w-3xl space-y-4 px-4 pt-3 sm:pt-6">
        <BackButton parent={back} />
        {!isUuid(id) ? (
          <Notice title="This recap doesn't exist" link={{ href: "/tournaments", label: "See tournaments" }} />
        ) : !playerId ? (
          isInitializing ? (
            <Spinner />
          ) : (
            <Notice
              title="Sign in to see your recap"
              body="Your matches, results and certificate from this tournament, in one place."
              link={{ href: "/join", label: "Sign in" }}
              secondary={{ href: tournamentPath(id, "results"), label: "See the results" }}
            />
          )
        ) : q.isPending ? (
          <Spinner />
        ) : q.isError ? (
          <div role="alert" className="rounded-3xl border border-border bg-card p-6 text-center">
            <p className="font-black">Couldn&apos;t load the recap</p>
            <button
              type="button"
              onClick={() => void q.refetch()}
              className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground"
            >
              <RefreshCw className="h-4 w-4" aria-hidden /> Retry
            </button>
          </div>
        ) : !tournament ? (
          <Notice title="This tournament isn't available" link={{ href: "/tournaments", label: "See tournaments" }} />
        ) : !recap || !recap.played ? (
          <Notice
            title={isOwn ? `You didn't play in ${tournament.name}` : `No matches found in ${tournament.name}`}
            body={isOwn ? "Recaps are made for everyone who played a match." : undefined}
            link={{ href: tournamentPath(id, "results"), label: "See the results" }}
          />
        ) : (
          <>
            <Hero
              recap={recap}
              tournamentId={id}
              tournamentName={tournament.name}
              dates={formatDateRange(tournament.start_date, tournament.end_date ?? tournament.start_date)}
              playerId={playerId}
              name={name}
              avatarUrl={player?.avatar_url ?? null}
              isOwn={isOwn}
            />

            {recap.events.map((event) => (
              <EventCard
                key={event.key}
                event={event}
                tournamentId={id}
                playerName={player?.full_name ?? ""}
                onCertificate={() =>
                  event.certificate &&
                  setCertificate({
                    recipient: event.sideLabel,
                    placement: event.certificate,
                    category: event.category ?? event.label,
                    tournamentName: tournament.name,
                    date: tournament.start_date ?? "",
                  })
                }
              />
            ))}

            {recap.videos.length > 0 && (
              <section aria-labelledby="recap-videos" className="rounded-3xl border border-border bg-card p-4 sm:p-5">
                <h2 id="recap-videos" className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-muted-foreground">
                  <PlaySquare className="h-4 w-4 text-primary" aria-hidden /> Watch
                </h2>
                <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {recap.videos.map((v) => (
                    <li key={v.matchId}>
                      <a
                        href={youTubeWatchUrl(v.videoId, v.start)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block overflow-hidden rounded-2xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span className="relative block aspect-video bg-muted">
                          <img src={youTubeThumbnail(v.videoId)} alt="" loading="lazy" className="h-full w-full object-cover" />
                          <span className="absolute inset-0 flex items-center justify-center bg-media/30 transition-colors group-hover:bg-media/40">
                            <PlaySquare className="h-8 w-8 text-on-media" aria-hidden />
                          </span>
                        </span>
                        <span className="block px-3 py-2 text-sm font-bold">{v.title}</span>
                        <span className="sr-only">Opens YouTube in a new tab</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <Link
                href={tournamentPath(id, "results")}
                className="inline-flex min-h-[44px] items-center gap-1 text-sm font-black text-primary hover:underline underline-offset-2"
              >
                All results <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
              {recap.seasonYear != null && (
                <Link
                  href={seasonRacePath(recap.seasonYear)}
                  className="inline-flex min-h-[44px] items-center gap-1 text-sm font-black text-primary hover:underline underline-offset-2"
                >
                  {recap.seasonYear} season race <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              )}
            </div>

            <TournamentSponsorStrip tournamentId={id} />
          </>
        )}
      </div>
      <CertificateDialog input={certificate} tournamentId={isUuid(id) ? id : undefined} onClose={() => setCertificate(null)} />
    </div>
  );
}

function Spinner() {
  return (
    <div className="flex justify-center py-10" role="status">
      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
      <span className="sr-only">Loading the recap…</span>
    </div>
  );
}

function Notice({
  title,
  body,
  link,
  secondary,
}: {
  title: string;
  body?: string;
  link: { href: string; label: string };
  secondary?: { href: string; label: string };
}) {
  return (
    <div className="rounded-3xl border border-border bg-card p-6 text-center">
      <Trophy className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden />
      <p className="font-black">{title}</p>
      {body && <p className="mt-1 text-sm text-muted-foreground">{body}</p>}
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Link
          href={link.href}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground"
        >
          {link.label} <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
        {secondary && (
          <Link
            href={secondary.href}
            className="inline-flex min-h-[44px] items-center rounded-xl border border-border-strong px-4 text-sm font-black text-soft"
          >
            {secondary.label}
          </Link>
        )}
      </div>
    </div>
  );
}

function Hero({
  recap,
  tournamentId,
  tournamentName,
  dates,
  playerId,
  name,
  avatarUrl,
  isOwn,
}: {
  recap: TournamentRecap;
  tournamentId: string;
  tournamentName: string;
  dates: string | null;
  playerId: string;
  name: string;
  avatarUrl: string | null;
  isOwn: boolean;
}) {
  const tiles: Array<{ label: string; value: string; sub?: string }> = [];
  if (recap.best) tiles.push({ label: "Best finish", value: recap.best.finish.label, sub: recap.best.event });
  tiles.push({ label: "Record", value: `${recap.wins}–${recap.losses}`, sub: recap.wins === 1 ? "1 win" : `${recap.wins} wins` });
  if (recap.points) tiles.push({ label: "Season points", value: `+${recap.points.points}`, sub: recap.seasonYear ? String(recap.seasonYear) : undefined });

  const rc = recap.rankChange;
  const headline = recapHeadline(recap);
  const shareTitle = `${isOwn ? "My" : `${name || "A player"}'s`} ${tournamentName} recap`;

  return (
    <section aria-labelledby="recap-title" className="overflow-hidden rounded-3xl bg-hero p-5 text-hero-foreground shadow-lg sm:p-8">
      <p className="text-xs font-black uppercase tracking-wider text-hero-muted">{isOwn ? "Your recap" : "Tournament recap"}</p>
      <div className="mt-2 flex items-center gap-3">
        <Avatar src={avatarUrl} name={name || "Player"} size="lg" />
        <div className="min-w-0">
          <h1 id="recap-title" className="break-words text-2xl font-black leading-tight sm:text-4xl">
            {name || "Player"}
          </h1>
          <p className="break-words text-sm text-hero-muted">{[tournamentName, dates].filter(Boolean).join(" · ")}</p>
        </div>
      </div>

      {/* Phones: the best finish gets the full width, record and points share the next row. */}
      <dl className={cn("mt-5 grid grid-cols-2 gap-2", tiles.length === 3 && "sm:grid-cols-3")}>
        {tiles.map((t, i) => (
          <div key={t.label} className={cn("min-w-0 rounded-2xl bg-hero-foreground/10 p-3", tiles.length === 3 && i === 0 && "col-span-2 sm:col-span-1")}>
            <dt className="text-[11px] font-semibold text-hero-muted">{t.label}</dt>
            <dd className="break-words text-lg font-black leading-tight tabular-nums sm:text-2xl">{t.value}</dd>
            {t.sub && <dd className="break-words text-[11px] text-hero-muted">{t.sub}</dd>}
          </div>
        ))}
      </dl>

      {rc && (
        <p className="mt-3 text-sm text-hero-muted">
          Club ranking:{" "}
          {rc.before != null && rc.after != null ? (
            <>
              #{rc.before} → <span className="font-black text-hero-foreground">#{rc.after}</span>
              {rc.change ? (
                <span className="font-black text-hero-foreground">
                  {" "}
                  ({rc.change > 0 ? `up ${rc.change}` : `down ${-rc.change}`})
                </span>
              ) : (
                " (no change)"
              )}
            </>
          ) : rc.after != null ? (
            <>
              new at <span className="font-black text-hero-foreground">#{rc.after}</span>
            </>
          ) : (
            "not ranked after this tournament"
          )}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <ShareRecapButton
          tournamentId={tournamentId}
          playerId={playerId}
          title={shareTitle}
          text={headline ? `🏸 ${shareTitle}: ${headline}.` : `🏸 ${shareTitle}.`}
        />
      </div>
    </section>
  );
}

const FINISH_STYLE: Record<EventFinish["kind"], string> = {
  winner: "bg-gold/15 text-gold border-gold/40",
  runnerUp: "bg-silver/15 text-foreground border-silver/60",
  third: "bg-bronze/15 text-bronze border-bronze/50",
  fourth: "bg-muted text-soft border-border",
  semi: "bg-primary/10 text-primary border-primary/30",
  round: "bg-muted text-soft border-border",
  playing: "bg-live/10 text-live border-live/30",
  team: "bg-muted text-soft border-border",
};

function pointsLine(p: EventPoints): string {
  const parts = [`+${SEASON_POINTS.entry} entry`];
  if (p.wins) parts.push(`+${SEASON_POINTS.win * p.wins} for ${p.wins === 1 ? "1 win" : `${p.wins} wins`}`);
  if (p.title) parts.push(`+${SEASON_POINTS.title} title`);
  if (p.runnerUp) parts.push(`+${SEASON_POINTS.runnerUp} runner-up`);
  return parts.join(" · ");
}

function EventCard({
  event,
  tournamentId,
  playerName,
  onCertificate,
}: {
  event: RecapEvent;
  tournamentId: string;
  playerName: string;
  onCertificate: () => void;
}) {
  const partner = event.team ? null : partnerFrom(event.sideLabel, playerName);
  return (
    <section aria-label={event.label} className="rounded-3xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-base font-black text-foreground">{event.label}</h2>
          {partner && <p className="break-words text-xs text-muted-foreground">with {displaySide(partner)}</p>}
        </div>
        {event.finish.kind !== "team" && (
          <span className={cn("shrink-0 rounded-full border px-2.5 py-1 text-xs font-black", FINISH_STYLE[event.finish.kind])}>
            {event.finish.label}
          </span>
        )}
      </div>

      {event.points && (
        <p className="mt-1 text-xs text-muted-foreground" title={SEASON_POINTS_EXPLAINER}>
          Season points: {pointsLine(event.points)} = <span className="font-black text-foreground">{event.points.points}</span>
        </p>
      )}

      {event.matches.length > 0 ? (
        <ol className="mt-3 divide-y divide-border">
          {event.matches.map((m) => (
            <MatchRowItem key={m.id} match={m} tournamentId={tournamentId} />
          ))}
        </ol>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">No matches played (byes only).</p>
      )}

      {event.certificate && (
        <button
          type="button"
          onClick={onCertificate}
          className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gold/50 bg-gold/10 px-4 text-sm font-black text-foreground hover:bg-gold/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Award className="h-4 w-4 text-gold" aria-hidden /> Certificate
        </button>
      )}
    </section>
  );
}

function MatchRowItem({ match, tournamentId }: { match: RecapMatch; tournamentId: string }) {
  const chip =
    match.result === "won"
      ? { text: "W", long: "Won", cls: "bg-success/15 text-success" }
      : match.result === "lost"
        ? { text: "L", long: "Lost", cls: "bg-destructive/10 text-destructive" }
        : { text: "–", long: match.statusLabel || "Not played yet", cls: "bg-muted text-muted-foreground" };
  const detail = [match.roundName, match.walkover ? "Walkover" : match.score].filter(Boolean).join(" · ");
  return (
    <li>
      <Link
        href={matchPath(tournamentId, match.id)}
        className="flex min-h-[44px] items-center gap-3 rounded-xl px-1 py-2 hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-black", chip.cls)}>
          <span aria-hidden>{chip.text}</span>
          <span className="sr-only">{chip.long}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-bold">vs {displaySide(match.opponent)}</span>
          {detail && <span className="block break-words text-xs text-muted-foreground tabular-nums">{detail}</span>}
        </span>
        {match.videoId && <PlaySquare className="h-4 w-4 shrink-0 text-primary" aria-label="Has a video" />}
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}
