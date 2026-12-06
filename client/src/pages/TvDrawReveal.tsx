import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useRoute } from "wouter";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Pause, Play, RotateCcw, Shuffle, Maximize2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { tournamentService } from "@/services/tournamentService";
import { buildDraw, type DrawMatch } from "@/lib/drawReveal";
import { usePageMeta } from "@/hooks/usePageMeta";

/**
 * TV draw ceremony: reveals each category's first-round draw one pairing at a
 * time on a projector. Keyboard: → / Space next, ← back, A auto-play,
 * R restart category, ↑/↓ switch category, F fullscreen.
 * /tv/draw lists tournaments; /tv/draw/:tournamentId runs the ceremony.
 */

const CAT_LABELS: Record<string, string> = {
  MS: "Men's Singles", WS: "Women's Singles", MD: "Men's Doubles",
  WD: "Women's Doubles", XD: "Mixed Doubles", BS: "Boys' Singles",
  GS: "Girls' Singles", BD: "Boys' Doubles", GD: "Girls' Doubles",
};
const AUTO_MS = 3500;

function TournamentPicker() {
  const { data, isLoading } = useQuery({
    queryKey: ["tv-draw-tournaments"],
    queryFn: async () => {
      const data = await tournamentService.fetchTournaments({
        status: ["draft", "active", "upcoming", "live"],
      });
      return (data ?? []).filter((t: any) => t.format_family !== "TEAM");
    },
  });
  return (
    <div className="min-h-screen bg-background text-foreground p-6">
      <Link href="/tv">
        <span className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground cursor-pointer text-sm font-bold">
          <ArrowLeft className="w-4 h-4" /> TV home
        </span>
      </Link>
      <div className="max-w-2xl mx-auto mt-10 text-center">
        <Shuffle className="w-12 h-12 mx-auto text-warning" />
        <h1 className="mt-4 text-4xl font-black">Tournament Screens</h1>
        <p className="mt-2 text-muted-foreground">Reveal the draw, or show who's next on each court with head-to-head stats.</p>
        <div className="mt-8 space-y-3 text-left">
          {isLoading && <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />}
          {!isLoading && (data?.length ?? 0) === 0 && (
            <p className="text-center text-muted-foreground">No upcoming or active tournaments with a draw.</p>
          )}
          {data?.map((t: any) => (
            <div key={t.id} className="rounded-2xl border border-border bg-card p-5">
              <div className="text-lg font-black">{t.name}</div>
              <div className="text-sm text-muted-foreground capitalize">
                {t.status}
                {t.start_date ? ` · ${new Date(t.start_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/tv/draw/${t.id}`}>
                  <span className="inline-block cursor-pointer rounded-lg bg-warning text-warning-foreground px-3 py-1.5 text-sm font-black">Draw ceremony</span>
                </Link>
                <Link href={`/tv/next/${t.id}`}>
                  <span className="inline-block cursor-pointer rounded-lg bg-info text-info-foreground px-3 py-1.5 text-sm font-black">Court display</span>
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Ceremony({ tournamentId }: { tournamentId: string }) {
  const reduceMotion = useReducedMotion();
  const { data, isLoading, error } = useQuery({
    queryKey: ["tv-draw", tournamentId],
    queryFn: async () => {
      const [t, m] = await Promise.all([
        tournamentService.fetchTournamentById(tournamentId),
        tournamentService.fetchTournamentMatches(tournamentId),
      ]);
      return { name: t?.name ?? "Tournament", draws: buildDraw((m ?? []) as DrawMatch[]) };
    },
  });

  const draws = data?.draws ?? [];
  const [catIdx, setCatIdx] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const [auto, setAuto] = useState(false);
  const current = draws[catIdx];
  const total = current?.pairs.length ?? 0;

  usePageMeta({ title: data ? `Draw · ${data.name}` : "Draw Ceremony", description: "Live draw ceremony" });

  const next = useCallback(() => {
    if (!current) return;
    if (revealed < total) setRevealed((r) => r + 1);
    else if (catIdx < draws.length - 1) {
      setCatIdx((i) => i + 1);
      setRevealed(0);
    } else setAuto(false);
  }, [current, revealed, total, catIdx, draws.length]);

  const prev = useCallback(() => setRevealed((r) => Math.max(0, r - 1)), []);
  const switchCat = useCallback(
    (d: number) => {
      setCatIdx((i) => Math.min(Math.max(0, i + d), Math.max(0, draws.length - 1)));
      setRevealed(0);
    },
    [draws.length],
  );

  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(next, revealed === total ? AUTO_MS * 1.5 : AUTO_MS);
    return () => clearTimeout(t);
  }, [auto, next, revealed, total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") prev();
      else if (e.key === "ArrowDown") switchCat(1);
      else if (e.key === "ArrowUp") switchCat(-1);
      else if (e.key.toLowerCase() === "a") setAuto((a) => !a);
      else if (e.key.toLowerCase() === "r") setRevealed(0);
      else if (e.key.toLowerCase() === "f") {
        if (document.fullscreenElement) document.exitFullscreen?.();
        else document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, switchCat]);

  // Keep the newest pairing on screen for long draws.
  const latestRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    latestRef.current?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  }, [revealed, catIdx, reduceMotion]);

  const cols = useMemo(() => (total > 16 ? "lg:grid-cols-3" : total > 6 ? "lg:grid-cols-2" : "lg:grid-cols-1"), [total]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-10 h-10 animate-spin text-warning" aria-label="Loading draw" />
      </div>
    );
  }
  if (error || !current) {
    return (
      <div className="min-h-screen bg-background text-soft flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-2xl font-bold">{error ? "Couldn't load the draw." : "This tournament has no draw yet."}</p>
        <p className="text-muted-foreground">Generate the bracket in Tournament Manager first.</p>
        <Link href="/tv/draw">
          <span className="text-warning font-bold cursor-pointer">← Choose another tournament</span>
        </Link>
      </div>
    );
  }

  const spring = reduceMotion ? { duration: 0 } : { type: "spring" as const, stiffness: 260, damping: 22 };

  return (
    <div
      className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--muted),_var(--background)_70%)] text-foreground flex flex-col"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button,a")) return;
        next();
      }}
    >
      <header className="px-6 pt-6 pb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-warning font-black tracking-[0.3em] text-xs sm:text-sm uppercase">Official Draw</p>
          <h1 className="text-2xl sm:text-4xl font-black">{data!.name}</h1>
        </div>
        <div className="text-right">
          <AnimatePresence mode="wait">
            <motion.div
              key={current.category}
              initial={reduceMotion ? false : { opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: 10 }}
            >
              <div className="text-3xl sm:text-5xl font-black text-warning">{CAT_LABELS[current.category] ?? current.category}</div>
              <div className="text-muted-foreground font-bold">
                {current.roundName} · {revealed}/{total} drawn
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </header>

      <main className={`flex-1 px-6 pb-24 grid gap-3 content-start grid-cols-1 md:grid-cols-2 ${cols}`} aria-live="polite">
        {current.pairs.slice(0, revealed).map((p, i) => {
          const latest = i === revealed - 1;
          return (
            <motion.div
              key={p.id}
              ref={latest ? latestRef : undefined}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.6, rotateX: 90 }}
              animate={{ opacity: 1, scale: 1, rotateX: 0 }}
              transition={spring}
              className={`scroll-mb-28 rounded-2xl border px-4 py-3 flex items-center gap-3 ${
                latest ? "border-warning bg-warning/10 shadow-[0_0_40px_-10px_color-mix(in_srgb,var(--warning)_60%,transparent)]" : "border-border-strong bg-card/70"
              }`}
            >
              <span className="w-9 h-9 shrink-0 rounded-full bg-muted flex items-center justify-center font-black text-warning tabular-nums">
                {p.slot}
              </span>
              <div className="min-w-0 flex-1 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-base sm:text-xl font-black">
                <span className="truncate text-right">{p.side1}</span>
                <span className="text-muted-foreground text-sm font-bold">vs</span>
                <span className={`truncate ${p.isBye ? "text-muted-foreground italic" : ""}`}>{p.side2}</span>
              </div>
            </motion.div>
          );
        })}
        {revealed === 0 && (
          <div className="col-span-full flex flex-col items-center justify-center py-24 text-muted-foreground">
            <Shuffle className="w-16 h-16 mb-4" />
            <p className="text-xl font-bold">Press → or tap to draw the first pairing</p>
          </div>
        )}
      </main>

      <footer className="fixed bottom-0 inset-x-0 px-4 py-3 bg-background/80 backdrop-blur border-t border-border flex items-center justify-between gap-2 text-sm">
        <Link href="/tv/draw">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground cursor-pointer font-bold">
            <ArrowLeft className="w-4 h-4" /> Exit
          </span>
        </Link>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => switchCat(-1)} disabled={catIdx === 0} className="p-2 rounded-lg hover:bg-muted disabled:opacity-30" aria-label="Previous category">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span className="px-2 font-bold text-soft tabular-nums">
            {catIdx + 1}/{draws.length}
          </span>
          <button type="button" onClick={() => switchCat(1)} disabled={catIdx >= draws.length - 1} className="p-2 rounded-lg hover:bg-muted disabled:opacity-30" aria-label="Next category">
            <ChevronRight className="w-5 h-5" />
          </button>
          <button type="button" onClick={() => setRevealed(0)} className="p-2 rounded-lg hover:bg-muted" aria-label="Restart category">
            <RotateCcw className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setAuto((a) => !a)}
            className={`ml-1 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-bold ${auto ? "bg-warning text-warning-foreground" : "bg-muted hover:bg-muted-strong"}`}
            aria-pressed={auto}
          >
            {auto ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />} Auto
          </button>
          <button
            type="button"
            onClick={() => (document.fullscreenElement ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.().catch(() => {}))}
            className="p-2 rounded-lg hover:bg-muted hidden sm:inline-flex"
            aria-label="Toggle fullscreen"
          >
            <Maximize2 className="w-5 h-5" />
          </button>
        </div>
        <button type="button" onClick={next} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground font-black">
          Next →
        </button>
      </footer>
    </div>
  );
}

export default function TvDrawReveal() {
  const [matched, params] = useRoute<{ tournamentId: string }>("/tv/draw/:tournamentId");
  return matched && params?.tournamentId ? <Ceremony tournamentId={params.tournamentId} /> : <TournamentPicker />;
}
