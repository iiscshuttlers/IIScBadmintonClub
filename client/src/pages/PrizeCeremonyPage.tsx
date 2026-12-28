import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Maximize2, Minimize2, RefreshCw, RotateCcw, Trophy } from "lucide-react";
import { BackButton } from "@/components/ui/BackButton";
import { PodiumStage } from "@/components/ceremony/PodiumStage";
import { PrintCertificatesButton } from "@/components/ceremony/PrintCertificatesButton";
import { useTournamentRoute } from "@/hooks/queries/useTournamentRoute";
import { useTournamentSponsors } from "@/hooks/queries/useTournamentSponsors";
import { SponsorStrip } from "@/components/sponsors/SponsorStrip";
import { usePageMeta } from "@/hooks/usePageMeta";
import { fetchTournamentMatches } from "@/services/tournamentService";
import { isUuid, tournamentManagePath } from "@/lib/tournamentRoutes";
import { ceremonyPodiums, ceremonySteps, podiumTiers, type CeremonyMatch } from "@/lib/ceremony";

/**
 * Prize ceremony for the venue screen: category by category, bronze, then
 * silver, then gold. Tap, Space or → reveals the next medal; ← goes back one.
 * Covers the whole window (and can go full screen on a projector).
 */
export default function PrizeCeremonyPage() {
  const { id = "" } = useParams<{ id: string }>();
  const route = useTournamentRoute(id);
  const tournament = route.kind === "ready" ? route.tournament : null;
  const name: string = tournament?.name ?? "Prize ceremony";
  usePageMeta({ title: tournament ? `${tournament.name} · Prize ceremony` : "Prize ceremony", description: "Medal winners, revealed one by one." });

  const matchesQ = useQuery({
    queryKey: ["ceremony-matches", id],
    // Plain array of rows: the query cache is persisted.
    queryFn: async () => (await fetchTournamentMatches(id)) as unknown as CeremonyMatch[],
    enabled: isUuid(id),
    staleTime: 30_000,
  });
  const matches = useMemo(() => matchesQ.data ?? [], [matchesQ.data]);
  const sponsors = useTournamentSponsors(id);
  const podiums = useMemo(() => ceremonyPodiums(matches), [matches]);
  const steps = useMemo(() => ceremonySteps(podiums), [podiums]);

  const [index, setIndex] = useState(0);
  const at = Math.min(index, steps.length - 1);
  const step = steps[at];
  const next = useCallback(() => setIndex((i) => Math.min(i + 1, steps.length - 1)), [steps.length]);
  const prev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (e.key === " " || e.key === "ArrowRight" || e.key === "PageDown" || e.key === "Enter") {
        // Enter on a focused button keeps its own action.
        if (e.key === "Enter" && target?.closest("button, a")) return;
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        prev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev]);

  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const podium = step?.kind === "category" ? podiums[step.podium] : null;
  const shown = step?.kind === "category" ? step.shown : [];
  const nextTier = podium ? podiumTiers(podium)[shown.length] : undefined;
  const hint = !step || step.kind === "end"
    ? null
    : nextTier
      ? `Tap or press Space for ${nextTier}`
      : step.podium + 1 < podiums.length
        ? `Tap for ${podiums[step.podium + 1].label}`
        : "Tap to finish";

  const loading = route.kind === "loading" || matchesQ.isLoading;
  const stop = (e: MouseEvent) => e.stopPropagation();

  const page = (
    <div className="fixed inset-0 z-[10000] flex flex-col bg-background text-foreground">
      <header className="flex items-center gap-2 border-b border-border bg-card/80 px-3 py-2" onClick={stop}>
        <BackButton
          parent={isUuid(id) ? `${tournamentManagePath(id)}&tab=wrapup` : "/tournaments"}
          aria-label="Leave the ceremony"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </BackButton>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-black">{name}</p>
          <p className="truncate text-xs text-muted-foreground">
            Prize ceremony
            {podium ? ` · ${podiums.indexOf(podium) + 1} of ${podiums.length}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={fullscreen ? "Leave full screen" : "Full screen"}
          className="hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-muted-foreground hover:bg-muted sm:inline-flex"
        >
          {fullscreen ? <Minimize2 className="h-5 w-5" aria-hidden /> : <Maximize2 className="h-5 w-5" aria-hidden />}
        </button>
      </header>

      <main
        className="flex flex-1 cursor-pointer select-none flex-col items-center justify-center overflow-y-auto px-4 py-6"
        onClick={() => (step?.kind === "category" ? next() : undefined)}
        aria-label="Ceremony stage. Tap for the next medal."
      >
        {loading ? (
          <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading results" />
        ) : route.kind === "not_found" ? (
          <p className="text-center text-lg font-bold">This tournament doesn't exist or isn't visible to you.</p>
        ) : matchesQ.isError || route.kind === "error" ? (
          <div className="space-y-3 text-center" onClick={stop}>
            <p className="text-lg font-bold">Couldn't load the results.</p>
            <button type="button" onClick={() => void matchesQ.refetch()} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground">
              <RefreshCw className="h-4 w-4" aria-hidden /> Retry
            </button>
          </div>
        ) : podiums.length === 0 ? (
          <div className="max-w-md space-y-3 text-center" onClick={stop}>
            <Trophy className="mx-auto h-12 w-12 text-faint" aria-hidden />
            <p className="text-xl font-black">No medals decided yet</p>
            <p className="text-sm text-muted-foreground">Medals appear here once the finals (or semi-finals) have results. Team events are not covered.</p>
            <button type="button" onClick={() => void matchesQ.refetch()} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border-strong px-4 text-sm font-bold">
              <RefreshCw className="h-4 w-4" aria-hidden /> Check again
            </button>
          </div>
        ) : podium ? (
          <PodiumStage podium={podium} shown={shown} />
        ) : (
          <div className="max-w-xl space-y-5 text-center" onClick={stop}>
            <Trophy className="mx-auto h-16 w-16 text-gold" aria-hidden />
            <p className="text-3xl font-black sm:text-5xl">Congratulations to every medal winner</p>
            <p className="text-muted-foreground">Thank you for playing {name}.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => setIndex(0)} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border-strong px-4 text-sm font-bold">
                <RotateCcw className="h-4 w-4" aria-hidden /> Start again
              </button>
              {tournament && (
                <PrintCertificatesButton tournament={{ id, name, start_date: tournament.start_date ?? null }} matches={matches} />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Sponsors: a slim band under the stage (nothing when there are none). */}
      <SponsorStrip sponsors={sponsors} variant="screen" heading="Thanks to our sponsors" className="h-14 shrink-0 border-t border-border bg-card/60 px-3" />

      {podiums.length > 0 && !loading && (
        <footer
          className="flex items-center gap-2 border-t border-border bg-card/80 px-3 pt-2"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom), 8px)" }}
          onClick={stop}
        >
          <button
            type="button"
            onClick={prev}
            disabled={at === 0}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border-strong px-3 text-sm font-bold disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden /> Back
          </button>
          <p className="min-w-0 flex-1 truncate text-center text-xs text-muted-foreground" aria-live="polite">{hint ?? "That's every category"}</p>
          <button
            type="button"
            onClick={next}
            disabled={step?.kind === "end"}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground disabled:opacity-40"
          >
            Next <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </footer>
      )}
    </div>
  );

  return createPortal(page, document.body);
}
