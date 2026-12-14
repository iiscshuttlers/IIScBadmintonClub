import { useMemo, useState } from "react";
import { Link, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, CalendarClock, Eye, Loader2, Printer, Radio, Shuffle } from "lucide-react";
import { BackButton } from "@/components/ui/BackButton";
import { JoinQrCard } from "@/components/clubnight/JoinQrCard";
import { CategoryEntriesCard } from "@/components/clubnight/CategoryEntriesCard";
import {
  admitWaitlist,
  fetchClubNightEntries,
  fetchDrawnCategories,
  goLive,
  goLiveMessage,
  makeClubNightDraw,
  type DrawResult,
} from "@/components/clubnight/clubNightActions";
import { printSheetsPath } from "@/components/print/PrintSheetsLink";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import { useManagedTournaments } from "@/hooks/useManagedTournaments";
import { useTournamentRoute } from "@/hooks/queries/useTournamentRoute";
import { usePageMeta } from "@/hooks/usePageMeta";
import { registrationKeys } from "@/hooks/useRegistration";
import { isRegistrationFlagOn } from "@/services/tournament/registrationEntries";
import { isUuid, tournamentManagePath, tournamentPath } from "@/lib/tournamentRoutes";
import { isDoublesCategory } from "@/lib/registration/partners";
import {
  CLUB_NIGHT_CATEGORY_LABELS,
  categoryState,
  categoryStateText,
  entriesByCategory,
} from "@/lib/clubNight";
import type { RegistrationTournament } from "@/types/registration";

/**
 * The organiser's Club Night console (/tournaments/:id/club-night): a QR code
 * for players to join, who has joined per category (refreshed every few
 * seconds), pairing for doubles players who came alone, and "Make the draw"
 * (random knockout per category, then Live). After the draw: Open Today.
 */
export default function ClubNightPage() {
  const { id = "" } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { confirm } = useConfirm();
  const { session } = useAuth();
  const managed = useManagedTournaments();
  const route = useTournamentRoute(id);
  const t = route.kind === "ready" ? (route.tournament as RegistrationTournament & { id: string; status: string; club_night?: boolean | null; created_by?: string | null }) : null;
  usePageMeta({ title: t ? `${t.name} · Club Night` : "Club Night", description: "Run tonight's Club Night: players join with a QR code, the draw is made on the spot." });

  const canManage = !!t && (managed.canManage(t.id) || (!!session?.user?.id && t.created_by === session.user.id));
  const categories = useMemo(() => (t?.categories ?? []).filter(Boolean), [t?.categories]);

  const drawnQ = useQuery({
    queryKey: ["club-night-drawn", id],
    queryFn: () => fetchDrawnCategories(id),
    enabled: !!t && canManage,
    refetchInterval: 15_000,
  });
  const drawnCats = drawnQ.data ?? [];
  const allDrawn = categories.length > 0 && categories.every((c) => drawnCats.includes(c));

  const entriesQ = useQuery({
    queryKey: ["club-night-entries", id],
    queryFn: () => fetchClubNightEntries(t!),
    enabled: !!t && canManage,
    // Live list while people are still joining.
    refetchInterval: allDrawn ? false : 5_000,
  });
  const entries = useMemo(() => entriesQ.data ?? [], [entriesQ.data]);
  const byCat = useMemo(() => entriesByCategory(entries, categories), [entries, categories]);
  const states = useMemo(
    () => Object.fromEntries(categories.map((c) => [c, categoryState(byCat[c] ?? [], drawnCats.includes(c))])),
    [categories, byCat, drawnCats],
  );
  const ready = categories.filter((c) => states[c]?.kind === "ready");
  const needPairs = categories.filter((c) => states[c]?.kind === "needs_pairs");

  const [busy, setBusy] = useState<"draw" | "live" | null>(null);
  const [result, setResult] = useState<DrawResult | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["club-night-entries", id] });
    void qc.invalidateQueries({ queryKey: ["club-night-drawn", id] });
    void qc.invalidateQueries({ queryKey: registrationKeys.all(id) });
  };

  const makeDraw = async () => {
    if (!t) return;
    setBusy("draw");
    try {
      // 1. Anyone still waiting (a capped category) comes in first.
      const moved = await admitWaitlist(t).catch(() => 0);
      const fresh = moved > 0 ? await fetchClubNightEntries(t) : entries;
      const freshBy = entriesByCategory(fresh, categories);
      const plan = categories.map((c) => ({ c, s: categoryState(freshBy[c] ?? [], drawnCats.includes(c)) }));
      const go = plan.filter((p) => p.s.kind === "ready");
      if (go.length === 0) {
        toast.error("No category is ready yet: each needs at least two entries, and doubles players need a partner.");
        return;
      }
      const skipped = plan.filter((p) => p.s.kind !== "ready" && p.s.kind !== "drawn");
      const doublesFor = (c: string) => isDoublesCategory(c);
      const ok = await confirm({
        title: "Make the draw?",
        description: [
          `Random knockout draw for ${go.map((p) => `${p.c} (${categoryStateText(p.s, doublesFor(p.c)).replace(/: ready$/, "")})`).join(", ")}.`,
          moved > 0 ? `${moved} waiting ${moved === 1 ? "entry was" : "entries were"} let in first.` : "",
          skipped.length ? `Not drawn: ${skipped.map((p) => `${p.c} (${categoryStateText(p.s, doublesFor(p.c))})`).join(", ")}.` : "",
          "Entries close for the drawn categories and the Club Night goes live.",
        ].filter(Boolean).join(" "),
        confirmLabel: "Make the draw",
        confirmVariant: "primary",
      });
      if (!ok) return;
      const res = await makeClubNightDraw(t, fresh, categories);
      setResult(res);
      setLiveError(res.liveError);
      toast.success(`Draw made: ${res.matches} match${res.matches === 1 ? "" : "es"}${res.byes ? `, ${res.byes} bye${res.byes === 1 ? "" : "s"} through` : ""}`);
      void qc.invalidateQueries({ queryKey: ["tournament-route", id] });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't make the draw");
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const retryLive = async () => {
    setBusy("live");
    try {
      await goLive(id);
      setLiveError(null);
      toast.success("The Club Night is live");
      void qc.invalidateQueries({ queryKey: ["tournament-route", id] });
    } catch (e) {
      setLiveError(goLiveMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const header = (
    <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-card px-3 py-2 shadow-sm">
      <BackButton parent="/host-tournament" aria-label="Back" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-muted-foreground hover:bg-muted">
        <ArrowLeft className="h-5 w-5" aria-hidden />
      </BackButton>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-sm font-black text-foreground">{t?.name ?? "Club Night"}</h1>
        <p className="truncate text-xs text-muted-foreground">Club Night console</p>
      </div>
      {t && (
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-widest ${t.status === "active" ? "bg-primary/20 text-primary" : "bg-success/15 text-success"}`}>
          {t.status === "active" ? "Live" : t.status === "upcoming" ? "Taking entries" : t.status}
        </span>
      )}
    </div>
  );

  if (route.kind === "loading" || (t && managed.isLoading && !canManage)) {
    return (
      <div className="min-h-screen bg-background">
        {header}
        <div className="flex justify-center py-16" role="status">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
          <span className="sr-only">Loading…</span>
        </div>
      </div>
    );
  }

  if (!t || !isUuid(id)) {
    return (
      <div className="min-h-screen bg-background">
        {header}
        <p className="mx-auto max-w-md px-4 py-16 text-center text-sm text-muted-foreground">
          {route.kind === "error" ? "Couldn't load this Club Night. Check your connection and try again." : "This Club Night doesn't exist or isn't visible to you."}
        </p>
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="min-h-screen bg-background">
        {header}
        <div className="mx-auto max-w-md space-y-3 px-4 py-16 text-center">
          <p className="text-sm text-muted-foreground">Only the Club Night's organisers can run the draw.</p>
          <Link href={tournamentPath(t.id)} className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground">
            Open the tournament
          </Link>
        </div>
      </div>
    );
  }

  const flagOn = isRegistrationFlagOn(t);
  const live = t.status === "active" || result?.live === true;
  const anyDrawn = drawnCats.length > 0 || !!result;
  const todayHref = `${tournamentManagePath(t.id)}&tab=today`;

  return (
    <div className="min-h-screen bg-background text-foreground pb-24 lg:pb-8">
      {header}
      <div className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-6">
        {!flagOn && (
          <div className="flex items-start gap-2 rounded-2xl border border-warning/40 bg-warning/10 p-3 text-sm text-foreground" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            <span>
              In-app entries are off for this tournament, so players can't join with the QR code. Turn on "Sign up in the app" in{" "}
              <Link href={tournamentManagePath(t.id)} className="font-bold text-primary underline">Manager → Setup</Link>.
            </span>
          </div>
        )}

        {/* After the draw: straight to running the night. */}
        {anyDrawn && (
          <section className="space-y-3 rounded-3xl border border-success/40 bg-success/10 p-4" aria-label="Draw made">
            <h2 className="flex items-center gap-2 text-base font-black">
              <Radio className="h-5 w-5 text-success" aria-hidden /> {live ? "Draw made. The Club Night is live." : "Draw made."}
            </h2>
            {result && (
              <p className="text-sm text-soft">
                {result.drawn.map((d) => `${d.category} (${d.entries})`).join(", ")}: {result.matches} match{result.matches === 1 ? "" : "es"}
                {result.byes ? `, ${result.byes} bye${result.byes === 1 ? "" : "s"} through` : ""}.
              </p>
            )}
            {liveError && (
              <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert">
                <p>It isn't live yet: {liveError}</p>
                <button
                  type="button"
                  onClick={() => void retryLive()}
                  disabled={busy === "live"}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground disabled:opacity-50"
                >
                  {busy === "live" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Go live
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Link href={todayHref} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground">
                <CalendarClock className="h-4 w-4" aria-hidden /> Open Today
              </Link>
              <Link href={tournamentPath(t.id, "draw")} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border-strong bg-card px-3 text-sm font-bold">
                <Eye className="h-4 w-4" aria-hidden /> See the draw
              </Link>
              <Link href={printSheetsPath(t.id)} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border-strong bg-card px-3 text-sm font-bold">
                <Printer className="h-4 w-4" aria-hidden /> Print score sheets
              </Link>
            </div>
          </section>
        )}

        {!allDrawn && <JoinQrCard tournamentId={t.id} name={t.name ?? "Club Night"} categories={categories} />}

        {/* The draw */}
        {!allDrawn && (
          <section className="space-y-3 rounded-3xl border border-border bg-card p-4 sm:p-5" aria-label="Make the draw">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-black">
                <Shuffle className="h-5 w-5 text-primary" aria-hidden /> Make the draw
              </h2>
              <span className="text-xs font-bold text-muted-foreground">
                {entries.length} entr{entries.length === 1 ? "y" : "ies"}
                {entriesQ.isFetching ? " · updating…" : ""}
              </span>
            </div>
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {categories.map((c) => (
                <li key={c} className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2 text-sm">
                  <span className="font-bold">{CLUB_NIGHT_CATEGORY_LABELS[c] ?? c}</span>
                  <span className="text-xs text-muted-foreground">{states[c] ? categoryStateText(states[c], isDoublesCategory(c)) : ""}</span>
                </li>
              ))}
            </ul>
            {needPairs.length > 0 && (
              <p className="text-xs text-warning">
                {needPairs.join(", ")}: pair the players who came alone (below) or take them out. Those categories are left out of the draw until then.
              </p>
            )}
            <p className="text-xs text-muted-foreground">A random knockout per category; byes fall at random. Waiting entries are let in first.</p>
            <button
              type="button"
              onClick={() => void makeDraw()}
              disabled={busy === "draw" || ready.length === 0}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-base font-black text-primary-foreground shadow-lg shadow-primary/20 disabled:opacity-50"
            >
              {busy === "draw" ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Shuffle className="h-5 w-5" aria-hidden />}
              {ready.length === 0 ? "Waiting for entries" : `Make the draw (${ready.join(", ")})`}
            </button>
          </section>
        )}

        {/* Who has joined */}
        <div className="space-y-3">
          <h2 className="px-1 text-sm font-black text-muted-foreground">Who has joined</h2>
          {entriesQ.isError && (
            <p className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm text-foreground" role="alert">
              Couldn't load the entries. Retrying…
            </p>
          )}
          {categories.map((c) => (
            <CategoryEntriesCard key={c} tournamentId={t.id} category={c} entries={byCat[c] ?? []} drawn={drawnCats.includes(c)} onChanged={refresh} />
          ))}
        </div>
      </div>
    </div>
  );
}
