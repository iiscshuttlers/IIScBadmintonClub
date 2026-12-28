import { useMemo } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Radio, Swords } from "lucide-react";
import { tournamentService } from "@/services/tournamentService";
import { headToHead, recentForm, type HistMatch } from "@/lib/headToHead";
import { usePageMeta } from "@/hooks/usePageMeta";
import { friendlySlotLabel } from "@/lib/slotLabel";
import { formatTime } from "@/lib/dates";
import { useTournamentSponsors } from "@/hooks/queries/useTournamentSponsors";
import { SponsorStrip } from "@/components/sponsors/SponsorStrip";

/**
 * TV "between matches" card for one court: who's on next, their ratings,
 * head-to-head record and recent form. Shows "Now on court" while a match is
 * live. Refreshes every 20 s. /tv/next/:tournamentId?court=1
 */

const LIVE = new Set(["in_progress", "playing", "live", "ongoing"]);
const WAITING = new Set(["scheduled", "pending"]);
const CAT: Record<string, string> = {
  MS: "Men's Singles", WS: "Women's Singles", MD: "Men's Doubles", WD: "Women's Doubles", XD: "Mixed Doubles",
};
const courtName = (c: string) => (/^c?\d+$/i.test(c.trim()) ? `Court ${c.replace(/^c/i, "")}` : c);

interface Row {
  id: string;
  court_number: string | null;
  status: string;
  scheduled_at: string | null;
  round: number | null;
  match_number: number | null;
  round_name: string | null;
  category: string | null;
  team1_label: string | null;
  team2_label: string | null;
  player1_id: string | null;
  player2_id: string | null;
  player3_id: string | null;
  player4_id: string | null;
  score: string | null;
}

const ids = (m: Row, s: 1 | 2) => (s === 1 ? [m.player1_id, m.player3_id] : [m.player2_id, m.player4_id]).filter((x): x is string => !!x);

function Form({ form }: { form: ("W" | "L")[] }) {
  if (!form.length) return <span className="text-muted-foreground text-lg">No results yet</span>;
  return (
    <div className="flex gap-1.5 justify-center">
      {form.map((r, i) => (
        <span key={i} className={`w-9 h-9 rounded-lg flex items-center justify-center font-black ${r === "W" ? "bg-success/20 text-success" : "bg-danger/20 text-danger"}`}>
          {r}
        </span>
      ))}
    </div>
  );
}

export default function TvNextUp() {
  const [, params] = useRoute<{ tournamentId: string }>("/tv/next/:tournamentId");
  const [location, setLocation] = useLocation();
  const tournamentId = params?.tournamentId ?? "";
  const court = new URLSearchParams(window.location.search).get("court") ?? "";

  const { data, isLoading } = useQuery({
    queryKey: ["tv-next", tournamentId],
    enabled: !!tournamentId,
    refetchInterval: 20_000,
    queryFn: async () => {
      const res = await tournamentService.fetchTvNextUpOverview(tournamentId);
      return { name: res.name, rows: (res.rows ?? []) as Row[] };
    },
  });

  const courts = useMemo(
    () => Array.from(new Set((data?.rows ?? []).map((r) => r.court_number!.trim()))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [data],
  );
  const activeCourt = court || courts[0] || "";
  const onCourt = (data?.rows ?? []).filter((r) => r.court_number!.trim() === activeCourt);
  const live = onCourt.find((r) => LIVE.has(r.status));
  const next = onCourt
    .filter((r) => WAITING.has(r.status) && r.player1_id && r.player2_id)
    .sort((a, b) => {
      const ta = a.scheduled_at ? Date.parse(a.scheduled_at) : Infinity;
      const tb = b.scheduled_at ? Date.parse(b.scheduled_at) : Infinity;
      return ta - tb || (a.round ?? 0) - (b.round ?? 0) || (a.match_number ?? 0) - (b.match_number ?? 0);
    })[0];

  const { data: info } = useQuery({
    queryKey: ["tv-next-h2h", next?.id],
    enabled: !!next,
    staleTime: 60_000,
    queryFn: async () => {
      const a = ids(next!, 1);
      const b = ids(next!, 2);
      const all = [...a, ...b];
      const { hist, players } = await tournamentService.fetchTvH2hHistory(all);
      const h = (hist ?? []) as unknown as HistMatch[];
      const elo = new Map((players ?? []).map((p: any) => [p.id, p.elo_rating as number | null]));
      const rating = (xs: string[]) => {
        const r = xs.map((x) => elo.get(x)).filter((x): x is number => x != null);
        return r.length ? Math.round(r.reduce((s, x) => s + x, 0) / r.length) : null;
      };
      return { h2h: headToHead(h, a, b), formA: recentForm(h, a), formB: recentForm(h, b), ratingA: rating(a), ratingB: rating(b) };
    },
  });

  usePageMeta({ title: `Next up · ${courtName(activeCourt || "Court")}`, description: "Court display" });
  const sponsors = useTournamentSponsors(tournamentId);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-10 h-10 animate-spin text-info" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_color-mix(in_srgb,var(--info)_25%,var(--background)),_var(--background)_65%)] text-foreground flex flex-col p-6 sm:p-10">
      <header className="flex items-start justify-between gap-4">
        <div>
          <Link href="/tv">
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground cursor-pointer font-bold">
              <ArrowLeft className="w-4 h-4" /> TV
            </span>
          </Link>
          <h1 className="mt-2 text-2xl sm:text-3xl font-black">{data?.name}</h1>
        </div>
        <div className="flex flex-wrap gap-2 justify-end" role="tablist" aria-label="Court">
          {courts.map((c) => (
            <button
              key={c}
              role="tab"
              aria-selected={c === activeCourt}
              onClick={() => setLocation(`${location}?court=${encodeURIComponent(c)}`)}
              className={`px-3 py-1.5 rounded-lg text-sm font-black ${c === activeCourt ? "bg-info text-info-foreground" : "bg-muted text-soft"}`}
            >
              {courtName(c)}
            </button>
          ))}
        </div>
      </header>

      {live && (
        <div className="mt-6 rounded-2xl border border-live/40 bg-live/10 px-5 py-3 flex items-center gap-3 text-lg font-bold">
          <Radio className="w-5 h-5 text-live animate-pulse" /> Now on court: {friendlySlotLabel(live.team1_label)} vs {friendlySlotLabel(live.team2_label)}
        </div>
      )}

      {!next ? (
        <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground">
          <Swords className="w-16 h-16 mb-4" />
          <p className="text-2xl font-bold">{courts.length ? `No more matches queued on ${courtName(activeCourt)}` : "No matches on court yet"}</p>
        </div>
      ) : (
        <main className="flex-1 flex flex-col justify-center">
          <p className="text-center text-info font-black tracking-[0.3em] uppercase text-sm">
            Next on {courtName(activeCourt)}
          </p>
          <p className="text-center text-soft font-bold mt-1">
            {CAT[next.category ?? ""] ?? next.category} · {next.round_name}
            {next.scheduled_at ? ` · ${formatTime(next.scheduled_at)}` : ""}
          </p>

          <div className="mt-8 grid grid-cols-[1fr_auto_1fr] items-center gap-4 sm:gap-10">
            {([1, 2] as const).map((s) => {
              const label = s === 1 ? next.team1_label : next.team2_label;
              const rating = s === 1 ? info?.ratingA : info?.ratingB;
              const form = s === 1 ? info?.formA : info?.formB;
              const card = (
                <div key={s} className="text-center space-y-3">
                  <div className="text-3xl sm:text-5xl font-black leading-tight break-words">{label}</div>
                  {rating != null && <div className="text-xl text-soft font-bold tabular-nums">Elo {rating}</div>}
                  <div>
                    <div className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">Last 5</div>
                    <Form form={form ?? []} />
                  </div>
                </div>
              );
              return s === 1 ? (
                [
                  card,
                  <div key="h2h" className="text-center">
                    <div className="text-xs uppercase tracking-widest text-muted-foreground font-bold">Head to head</div>
                    <div className="text-5xl sm:text-7xl font-black tabular-nums">
                      {info ? `${info.h2h.aWins}–${info.h2h.bWins}` : "–"}
                    </div>
                    {info && info.h2h.meetings.length === 0 && <div className="text-muted-foreground font-bold">First meeting</div>}
                  </div>,
                ]
              ) : (
                card
              );
            })}
          </div>

          {info && info.h2h.meetings.length > 0 && (
            <ul className="mt-10 max-w-2xl mx-auto w-full space-y-1.5">
              {info.h2h.meetings.slice(0, 3).map((m) => (
                <li key={m.id} className="flex justify-between gap-4 text-soft text-lg">
                  <span className="truncate">
                    {m.aWon ? next.team1_label : next.team2_label} won{m.where ? ` · ${m.where}` : ""}
                  </span>
                  <span className="tabular-nums text-muted-foreground shrink-0">{m.score}</span>
                </li>
              ))}
            </ul>
          )}
        </main>
      )}

      {/* Sponsors: a quiet footer (nothing when there are none). */}
      <SponsorStrip sponsors={sponsors} variant="screen" className="mt-6 h-14 shrink-0 border-t border-border/60 pt-3" />
    </div>
  );
}
