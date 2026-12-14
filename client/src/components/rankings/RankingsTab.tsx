import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ChevronDown, Trophy } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { RankMovementBadge } from "@/components/players-directory/RankMovementBadge";
import { SeasonRace } from "@/components/rankings/SeasonRace";
import { useAuth } from "@/contexts/AuthContext";
import { usePlayers } from "@/hooks/usePlayers";
import { useRankingMovement } from "@/hooks/queries/useRankingMovement";
import { useSeasonStandings } from "@/hooks/queries/useSeasonStandings";
import { useSectionParams } from "@/hooks/useSectionParams";
import { currentYearIST } from "@/lib/dates";
import { getDepartmentAcronym } from "@/data/departments";
import { parseWinLossRecord } from "@/lib/playerUtils";
import { cn } from "@/lib/utils";
import type { RankList, RankMovement } from "@/lib/rankMovement";

const LISTS: { id: RankList; label: string; record: string }[] = [
  { id: "overall", label: "Overall", record: "win_loss_record" },
  { id: "singles", label: "Singles", record: "singles_record" },
  { id: "doubles", label: "Doubles", record: "doubles_record" },
  { id: "mixed", label: "Mixed", record: "mixed_record" },
];

/**
 * Public club rankings (BWF-style table): one list per discipline, the club
 * rank rule from the database (rating, then win %), and movement since the
 * last rating tournament. Ratings themselves stay off the public table.
 * "Season" (?view=season&season=YYYY) shows the year's season race instead,
 * once its database function is deployed.
 */
export function RankingsTab() {
  const [list, setList] = useState<RankList>("overall");
  const { profile } = useAuth();
  const [params, updateParams] = useSectionParams();
  // The current season's standings double as the "is the season race deployed?" check.
  const seasonProbe = useSeasonStandings(currentYearIST());
  const seasonAvailable = Array.isArray(seasonProbe.data);
  const seasonView = seasonAvailable && params.get("view") === "season";
  // A shared season link waits for the check instead of flashing the club rankings.
  const seasonPending = params.get("view") === "season" && seasonProbe.isPending;
  const movement = useRankingMovement(list, !seasonView && !seasonPending);
  const players = usePlayers();

  const rows = useMemo(() => {
    const byId = new Map((players.data ?? []).map((p: any) => [p.id as string, p]));
    const recordKey = LISTS.find((l) => l.id === list)!.record;
    return Object.entries(movement.data ?? {})
      .map(([id, m]) => {
        const p: any = byId.get(id);
        if (!p) return null;
        const { wins, losses } = parseWinLossRecord(p[recordKey]);
        return { id, m, p, wins, losses };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => a.m.rank - b.m.rank || String(a.p.full_name).localeCompare(String(b.p.full_name)));
  }, [movement.data, players.data, list]);

  const sinceTournament = rows.find((r) => r.m.sinceTournament)?.m.sinceTournament ?? null;
  const loading = movement.isLoading || players.isLoading;

  const pill = (active: boolean) =>
    cn(
      "shrink-0 min-h-[44px] px-4 rounded-xl text-sm font-black transition-all border",
      active ? "bg-primary text-primary-foreground border-primary shadow" : "border-border-strong text-muted-foreground hover:border-primary",
    );

  return (
    <div className="container mx-auto px-4 py-6 max-w-3xl space-y-4">
      <div role="group" aria-label="Ranking list" className="flex items-center gap-2 overflow-x-auto pb-1">
        {LISTS.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={!seasonView && list === l.id}
            onClick={() => {
              setList(l.id);
              if (seasonView) updateParams({ view: null, season: null });
            }}
            className={pill(!seasonView && list === l.id)}
          >
            {l.label}
          </button>
        ))}
        {seasonAvailable && (
          <>
            <span aria-hidden className="h-6 w-px shrink-0 bg-border-strong" />
            <button
              type="button"
              aria-pressed={seasonView}
              onClick={() => !seasonView && updateParams({ view: "season" })}
              className={pill(seasonView)}
            >
              Season
            </button>
          </>
        )}
      </div>

      {seasonPending ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading the season race">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-12 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : seasonView ? (
        <SeasonRace
          yearParam={params.get("season")}
          onYearChange={(y) => updateParams({ season: String(y) }, { replace: true })}
        />
      ) : (
        <ClubRankings list={list} rows={rows} loading={loading} sinceTournament={sinceTournament} myId={profile?.id} />
      )}
    </div>
  );
}

interface RankRow {
  id: string;
  m: RankMovement;
  p: any;
  wins: number;
  losses: number;
}

function ClubRankings({
  list,
  rows,
  loading,
  sinceTournament,
  myId,
}: {
  list: RankList;
  rows: RankRow[];
  loading: boolean;
  sinceTournament: string | null;
  myId: string | undefined;
}) {
  return (
    <>
      <p className="text-xs text-muted-foreground">
        Ranked by rating from tournament matches.
        {sinceTournament ? <> Arrows show the change since <span className="font-bold text-soft">{sinceTournament}</span>.</> : null}
      </p>

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading rankings">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-12 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <Trophy className="w-8 h-8 mx-auto mb-3 text-muted-foreground" aria-hidden />
          <p className="font-black text-soft">No rankings yet</p>
          <p className="text-sm text-muted-foreground mt-1">Players appear here after their first rated tournament match.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <table className="w-full text-sm">
            <caption className="sr-only">{LISTS.find((l) => l.id === list)!.label} club rankings</caption>
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border">
                <th scope="col" className="py-2 pl-3 pr-1 text-left font-black w-14">Rank</th>
                <th scope="col" className="py-2 px-2 text-left font-black">Player</th>
                <th scope="col" className="py-2 px-2 text-right font-black whitespace-nowrap">W–L</th>
                <th scope="col" className="py-2 pl-2 pr-3 text-right font-black whitespace-nowrap hidden sm:table-cell">Win %</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ id, m, p, wins, losses }) => {
                const isMe = myId === id;
                const played = wins + losses;
                return (
                  <tr key={id} className={cn("border-b border-border last:border-0", isMe && "bg-primary/10")}>
                    <td className="py-2 pl-3 pr-1 align-middle whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-black tabular-nums text-soft w-6 text-right">{m.rank}</span>
                        <RankMovementBadge movement={m} className="w-7" />
                      </div>
                    </td>
                    <td className="py-2 px-2 align-middle w-full max-w-0">
                      <Link href={`/player/${id}`} className="flex items-center gap-2 min-w-0 hover:text-primary transition-colors">
                        <Avatar src={p.avatar_url} name={p.full_name} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold">
                            {p.full_name}
                            {isMe && <span className="ml-1.5 text-[10px] font-black uppercase text-primary">You</span>}
                          </span>
                          {p.department && (
                            <span className="block truncate text-[11px] text-muted-foreground">{getDepartmentAcronym(p.department)}</span>
                          )}
                        </span>
                      </Link>
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold align-middle whitespace-nowrap">
                      {played ? `${wins}–${losses}` : "—"}
                    </td>
                    <td className="py-2 pl-2 pr-3 text-right tabular-nums text-muted-foreground align-middle hidden sm:table-cell">
                      {played ? `${Math.round((wins / played) * 100)}%` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <HowRankingWorks />
    </>
  );
}

function HowRankingWorks() {
  return (
    <details className="group rounded-2xl border border-border bg-card p-4">
      <summary className="flex items-center justify-between gap-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden font-black text-sm text-soft">
        How ranking works
        <ChevronDown className="w-4 h-4 text-muted-foreground group-open:rotate-180 transition-transform" aria-hidden />
      </summary>
      <ul className="mt-3 space-y-2 text-sm text-muted-foreground list-disc pl-5">
        <li>Every match in a tournament that counts for rating moves both sides' ratings. Beating a higher-rated player earns more than beating a lower-rated one.</li>
        <li>Singles, doubles and mixed have their own rankings. Overall uses your overall rating.</li>
        <li>Everyone starts at the same rating and appears here after their first rated tournament match.</li>
        <li>Players on the same rating are separated by win %. Players still level share the rank.</li>
        <li>Rankings change only when tournament matches are played, so the arrows show the change since the start of the last tournament.</li>
      </ul>
    </details>
  );
}
