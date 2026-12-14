import { useMemo } from "react";
import { Link } from "wouter";
import { ChevronRight, RefreshCw, Trophy } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { useAuth } from "@/contexts/AuthContext";
import { useSeasonStandings, useSeasonYears } from "@/hooks/queries/useSeasonStandings";
import { currentYearIST } from "@/lib/dates";
import { displayName } from "@/lib/displayName";
import { SEASON_POINTS_EXPLAINER, pickSeasonYear, rankStandings } from "@/lib/seasonRace";
import { featuredReviewYear, yearReviewPath } from "@/lib/yearInReview";
import { cn } from "@/lib/utils";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The season race (Rankings → Season): points from the year's individual
 * tournament events, one table per calendar year. Rows link to profiles and
 * the signed-in player's row is highlighted.
 */
export function SeasonRace({ yearParam, onYearChange }: { yearParam: string | null; onYearChange: (year: number) => void }) {
  const { profile } = useAuth();
  const current = currentYearIST();
  const yearsQ = useSeasonYears();
  const years = yearsQ.data ?? [current];
  const year = pickSeasonYear(yearParam, years) ?? current;
  const standings = useSeasonStandings(year);

  const rows = useMemo(() => rankStandings((standings.data ?? []).filter((r) => r.points > 0)), [standings.data]);
  const mine = profile?.id ? rows.find((r) => r.player_id === profile.id) : undefined;
  const showReviewLink = year < current || featuredReviewYear() === year;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2">
          <span className="text-xs font-black uppercase tracking-wider text-muted-foreground">Season</span>
          <select
            value={year}
            onChange={(e) => onYearChange(Number(e.target.value))}
            className="min-h-[44px] rounded-xl border border-border-strong bg-background px-3 text-sm font-black text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        {showReviewLink && (
          <Link
            href={yearReviewPath(year)}
            className="inline-flex min-h-[44px] items-center gap-1 text-sm font-black text-primary hover:underline underline-offset-2"
          >
            {year} awards <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>

      <p className="text-xs text-muted-foreground">{SEASON_POINTS_EXPLAINER}</p>

      {mine && (
        <p className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-bold text-soft">
          You&apos;re <span className="font-black text-primary">#{mine.rank}</span> in {year} with {plural(mine.points, "point")}.
        </p>
      )}

      {standings.isPending ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading the season race">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-12 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : standings.isError ? (
        <div role="alert" className="rounded-2xl border border-border bg-card p-6 text-center">
          <p className="font-black text-soft">Couldn&apos;t load the season race</p>
          <button
            type="button"
            onClick={() => void standings.refetch()}
            className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground"
          >
            <RefreshCw className="h-4 w-4" aria-hidden /> Retry
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <Trophy className="w-8 h-8 mx-auto mb-3 text-muted-foreground" aria-hidden />
          <p className="font-black text-soft">No season points in {year} yet</p>
          <p className="text-sm text-muted-foreground mt-1">Points come with the season&apos;s first tournament.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <table className="w-full text-sm">
            <caption className="sr-only">Season race {year}</caption>
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border">
                <th scope="col" className="py-2 pl-3 pr-1 text-left font-black w-12">Rank</th>
                <th scope="col" className="py-2 px-2 text-left font-black">Player</th>
                <th scope="col" className="py-2 px-2 text-right font-black">Pts</th>
                <th scope="col" className="py-2 px-2 text-right font-black">Wins</th>
                <th scope="col" className="py-2 px-2 text-right font-black hidden sm:table-cell">Titles</th>
                <th scope="col" className="py-2 pl-2 pr-3 text-right font-black hidden sm:table-cell">Events</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isMe = profile?.id === r.player_id;
                return (
                  <tr key={r.player_id} className={cn("border-b border-border last:border-0", isMe && "bg-primary/10")}>
                    <td className="py-2 pl-3 pr-1 align-middle font-black tabular-nums text-soft">{r.rank}</td>
                    <td className="py-1 px-2 align-middle w-full max-w-0">
                      <Link
                        href={`/player/${r.player_id}`}
                        className="flex min-h-[44px] items-center gap-2 min-w-0 hover:text-primary transition-colors"
                      >
                        <Avatar src={r.avatar_url} name={r.full_name} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold">
                            {displayName(r.full_name)}
                            {isMe && <span className="ml-1.5 text-[10px] font-black uppercase text-primary">You</span>}
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground sm:hidden">
                            {[r.titles ? plural(r.titles, "title") : "", plural(r.entries, "event")].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="py-2 px-2 text-right align-middle font-black tabular-nums text-primary">{r.points}</td>
                    <td className="py-2 px-2 text-right align-middle tabular-nums font-bold">{r.wins}</td>
                    <td className="py-2 px-2 text-right align-middle tabular-nums text-muted-foreground hidden sm:table-cell">{r.titles || "—"}</td>
                    <td className="py-2 pl-2 pr-3 text-right align-middle tabular-nums text-muted-foreground hidden sm:table-cell">{r.entries}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
