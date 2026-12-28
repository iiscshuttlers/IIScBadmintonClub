import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Printer, RefreshCw } from "lucide-react";
import { BackButton } from "@/components/ui/BackButton";
import { ScoreSheetCard } from "@/components/print/ScoreSheetCard";
import { OrderOfPlayTable } from "@/components/print/OrderOfPlayTable";
import { useTournamentRoute } from "@/hooks/queries/useTournamentRoute";
import { useTournamentSponsors } from "@/hooks/queries/useTournamentSponsors";
import { SponsorStrip } from "@/components/sponsors/SponsorStrip";
import { sponsorNames } from "@/lib/sponsors";
import { usePageMeta } from "@/hooks/usePageMeta";
import { fetchTournamentMatches } from "@/services/tournamentService";
import { isUuid, tournamentManagePath } from "@/lib/tournamentRoutes";
import { publicLink } from "@/lib/registration/poster";
import { formatDate, generatedAtLabel } from "@/lib/dates";
import {
  courtChoices,
  dayChoices,
  orderOfPlayByCourt,
  parsePrintFilters,
  printHeading,
  printQuery,
  printableMatches,
  scoreSheetOf,
  sheetPages,
  type PrintFilters,
  type PrintMatch,
} from "@/lib/printSheets";

/**
 * Paper backup: printable score sheets (two per A4) and the order of play per
 * court, for the matches still to play. `?court=` (any spelling of a court, or
 * "none") and `?day=` (YYYY-MM-DD, IST) pick the matches.
 *
 * Rendered into <body> as a full-screen page; when printing, everything else
 * on the page is hidden and the print-out is black on white.
 */

// Print-only rules. Colour keywords, not theme tokens: paper is always white.
const PRINT_CSS = `
@page { size: A4; margin: 10mm; }
@media print {
  html, body { background: white !important; }
  body > *:not([data-print-root]) { display: none !important; }
  [data-print-root] { position: static !important; inset: auto !important; overflow: visible !important; height: auto !important; z-index: auto !important; background: white !important; color: black !important; }
  [data-print-root] * { color: black !important; background: transparent !important; border-color: black !important; box-shadow: none !important; }
  [data-print-root] .print-hide { display: none !important; }
  [data-print-root] .print-only { display: block !important; }
  [data-print-root] .print-main { padding: 0 !important; max-width: none !important; }
  [data-print-root] .print-order { break-after: page; }
  [data-print-root] .print-avoid-break { break-inside: avoid; }
  [data-print-root] .overflow-x-auto { overflow: visible !important; }
  [data-print-root] .print-page { break-after: page; height: 276mm; display: flex !important; flex-direction: column; gap: 6mm; margin: 0 !important; }
  [data-print-root] .print-page:last-child { break-after: auto; }
  [data-print-root] .print-page .print-sheet { flex: 1 1 0; border-radius: 0; }
}
`;

const selectCls =
  "min-h-[44px] w-full rounded-xl border border-border-strong bg-background px-3 text-sm font-bold text-foreground";

export default function TournamentPrintPage() {
  const { id = "" } = useParams<{ id: string }>();
  const search = useSearch();
  const [, navigate] = useLocation();
  const filters = useMemo(() => parsePrintFilters(search), [search]);
  const route = useTournamentRoute(id);
  const tournament = route.kind === "ready" ? route.tournament : null;
  const name: string = tournament?.name ?? "Tournament";

  usePageMeta({ title: tournament ? `${tournament.name} · Score sheets` : "Score sheets", description: "Printable score sheets and order of play." });

  const matchesQ = useQuery({
    queryKey: ["print-matches", id],
    // Plain array of rows: the query cache is persisted.
    queryFn: async () => (await fetchTournamentMatches(id)) as unknown as PrintMatch[],
    enabled: isUuid(id),
    staleTime: 15_000,
  });
  const all = useMemo(() => matchesQ.data ?? [], [matchesQ.data]);
  const chosen = useMemo(() => printableMatches(all, filters), [all, filters]);
  const groups = useMemo(() => orderOfPlayByCourt(chosen), [chosen]);
  const pages = useMemo(() => sheetPages(chosen.map(scoreSheetOf)), [chosen]);
  const courts = useMemo(() => courtChoices(printableMatches(all, { court: null, day: filters.day })), [all, filters.day]);
  const days = useMemo(() => dayChoices(all), [all]);

  // Sponsors: logos under the order-of-play heading, one line on each score sheet.
  const sponsors = useTournamentSponsors(id);
  const sponsorLine = sponsors.length ? `Supported by ${sponsorNames(sponsors)}` : undefined;

  const [showOrder, setShowOrder] = useState(true);
  const [showSheets, setShowSheets] = useState(true);

  const setFilter = (patch: Partial<PrintFilters>) =>
    navigate(`/tournaments/${encodeURIComponent(id)}/print${printQuery({ ...filters, ...patch })}`, { replace: true });

  const native = Capacitor.isNativePlatform();
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicLink(`/tournaments/${id}/print${printQuery(filters)}`));
      toast.success("Link copied: open it in a browser to print");
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  const heading = printHeading(filters);
  const nothing = !matchesQ.isLoading && chosen.length === 0;

  const page = (
    <div data-print-root className="fixed inset-0 z-[10000] overflow-y-auto bg-background text-foreground">
      <style>{PRINT_CSS}</style>

      {/* Toolbar (screen only) */}
      <div className="print-hide sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-card px-3 py-2 shadow-sm">
        <BackButton
          parent={isUuid(id) ? `${tournamentManagePath(id)}&tab=today` : "/tournaments"}
          aria-label="Back"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </BackButton>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-black">Score sheets</h1>
          <p className="truncate text-xs text-muted-foreground">{name}</p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={chosen.length === 0 || (!showOrder && !showSheets)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground disabled:opacity-50"
        >
          <Printer className="h-4 w-4" aria-hidden /> Print
        </button>
      </div>

      <div className="print-main mx-auto max-w-4xl space-y-4 px-3 py-4 sm:px-6">
        {/* Choices (screen only) */}
        <section className="print-hide space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4" aria-label="What to print">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-bold text-muted-foreground">
              Court
              <select value={filters.court ?? ""} onChange={(e) => setFilter({ court: e.target.value || null })} className={selectCls}>
                <option value="">All courts</option>
                {courts.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-bold text-muted-foreground">
              Day
              <select value={filters.day ?? ""} onChange={(e) => setFilter({ day: e.target.value || null })} className={selectCls}>
                <option value="">Every day</option>
                {filters.day && !days.includes(filters.day) && <option value={filters.day}>{formatDate(filters.day, { weekday: "short" })}</option>}
                {days.map((d) => (
                  <option key={d} value={d}>{formatDate(d, { weekday: "short" })}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { on: showOrder, set: setShowOrder, label: "Order of play" },
              { on: showSheets, set: setShowSheets, label: "Score sheets" },
            ].map((t) => (
              <label key={t.label} className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-border px-3 text-sm font-bold">
                <input type="checkbox" checked={t.on} onChange={(e) => t.set(e.target.checked)} className="h-5 w-5 accent-primary" />
                {t.label}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {chosen.length} match{chosen.length === 1 ? "" : "es"} still to play
            {showSheets && chosen.length > 0 ? ` · ${pages.length} page${pages.length === 1 ? "" : "s"} of score sheets, two per A4` : ""}.
            {filters.day ? " Matches with no time yet are included." : ""}
          </p>
          {native && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              <span>The Android app may not print. Open this page in a browser to print or save it as a PDF.</span>
              <button type="button" onClick={() => void copyLink()} className="min-h-[44px] rounded-xl border border-border-strong bg-card px-3 font-bold">
                Copy link
              </button>
            </div>
          )}
        </section>

        {matchesQ.isLoading || route.kind === "loading" ? (
          <div className="print-hide flex justify-center py-12" role="status">
            <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
            <span className="sr-only">Loading matches…</span>
          </div>
        ) : matchesQ.isError ? (
          <div className="print-hide rounded-2xl border border-border bg-card p-6 text-center">
            <p className="text-sm font-bold">Couldn't load the matches.</p>
            <button type="button" onClick={() => void matchesQ.refetch()} className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary/10 px-4 text-sm font-black text-primary">
              <RefreshCw className="h-4 w-4" aria-hidden /> Retry
            </button>
          </div>
        ) : nothing ? (
          <div className="print-hide rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
            No matches left to play for {heading.toLowerCase().startsWith("all") ? "this tournament" : heading}.
          </div>
        ) : (
          <>
            {showOrder && (
              <div className="space-y-3">
                <header className="space-y-0.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{name}</p>
                  <h2 className="text-lg font-black">Order of play · {heading}</h2>
                  <p className="text-xs text-muted-foreground">Printed {generatedAtLabel()}</p>
                </header>
                <SponsorStrip sponsors={sponsors} variant="print" />
                <OrderOfPlayTable groups={groups} />
              </div>
            )}
            {showSheets &&
              pages.map((sheets, i) => (
                <div key={sheets[0].id} className="print-page space-y-3">
                  <p className="print-hide text-xs font-bold text-muted-foreground">Page {i + 1} of {pages.length}</p>
                  {sheets.map((s) => (
                    <ScoreSheetCard key={s.id} sheet={s} tournamentName={name} sponsorLine={sponsorLine} />
                  ))}
                </div>
              ))}
          </>
        )}
      </div>
    </div>
  );

  return createPortal(page, document.body);
}
