import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { BarChart3, Clock, Download, FileText, Flag, Loader2, Medal, PartyPopper, RefreshCw, Sparkles, Star, Trophy, Users } from "lucide-react";
import { tournamentService } from "@/services/tournamentService";
import { computeReport, matchesToCsv, type ReportMatch, type TournamentReport } from "@/lib/tournamentReport";
import { summariseFeedback, type FeedbackSummary } from "@/lib/tournamentFeedback";
import { friendlySlotLabel } from "@/lib/slotLabel";
import { formatDateTime, generatedAtLabel } from "@/lib/dates";
import { formatNumber } from "@/lib/utils";
import { Link } from "wouter";
import { PrintCertificatesButton } from "@/components/ceremony/PrintCertificatesButton";

/**
 * Organizer wrap-up: headline numbers, results per category, highlights and
 * umpire tally for a tournament, with CSV (all matches) and PDF (summary) export.
 * Winners reach the public Winners Wall automatically once the tournament is
 * archived (useArchivedTournaments derives them from the Final/3rd-place rows).
 */

const cardCls = "bg-card rounded-2xl border border-border p-5 shadow-sm";

const fmtDateTime = (iso?: string) => formatDateTime(iso, { year: "auto" }) || "—";

const fileSafe = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "tournament";

async function saveFile(fileName: string, data: string, mime: string, isBase64 = false) {
  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({
      path: fileName,
      data,
      directory: Directory.Cache,
      ...(isBase64 ? {} : { encoding: Encoding.UTF8 }),
    });
    await Share.share({ title: fileName, files: [uri], dialogTitle: "Save or share report" });
    return;
  }
  const blob = isBase64
    ? new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mime })
    : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function buildPdf(name: string, r: TournamentReport, umpireNames: Record<string, string>, registered: number | null) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const left = 16;
  let y = 20;
  const line = (text: string, size = 11, bold = false, gap = 6) => {
    if (y > 280) {
      pdf.addPage();
      y = 20;
    }
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    for (const l of pdf.splitTextToSize(text, 178)) {
      pdf.text(l, left, y);
      y += gap;
    }
  };

  line("IISc Badminton Club", 10, true);
  line(`${name} — Wrap-up report`, 18, true, 9);
  line(`Generated ${generatedAtLabel()}`, 9, false, 8);

  line("Summary", 13, true, 7);
  line(`Players: ${r.players}${registered != null ? ` (registered: ${registered})` : ""}`);
  line(`Matches: ${r.totalMatches} — completed ${r.completed}, walkovers ${r.walkovers}, remaining ${r.remaining}`);
  line(`Courts used: ${r.courtsUsed.join(", ") || "—"}`);
  line(`First match started: ${fmtDateTime(r.firstStart)} · Last match ended: ${fmtDateTime(r.lastEnd)}`);
  if (r.avgMatchMins) line(`Average match length: ${Math.round(r.avgMatchMins)} min`);
  line(`Total points played: ${formatNumber(r.totalPoints)}`, 11, false, 9);

  line("Results", 13, true, 7);
  for (const c of r.categories) {
    line(`${c.category} (${c.players} players, ${c.matches} matches)`, 11, true);
    if (c.winner) line(`   Champion: ${c.winner}`);
    if (c.runnerUp) line(`   Runner-up: ${c.runnerUp}`);
    if (c.third.length) line(`   Third: ${c.third.join(" / ")}`);
    if (!c.winner) line("   Final not yet played");
    y += 2;
  }

  if (r.highlights.length) {
    line("Highlights", 13, true, 7);
    for (const h of r.highlights) {
      line(`${h.label}: ${friendlySlotLabel(h.match.team1_label)} vs ${friendlySlotLabel(h.match.team2_label)} (${h.match.category}) — ${h.detail}${h.match.score ? `, ${h.match.score}` : ""}`);
    }
    y += 3;
  }

  if (r.umpires.length) {
    line("Officials", 13, true, 7);
    for (const u of r.umpires) line(`${umpireNames[u.id] ?? "Umpire"}: ${u.matches} match${u.matches === 1 ? "" : "es"}`);
  }
  return pdf;
}

export function TournamentReportPanel({
  tournament,
}: {
  tournament: {
    id: string;
    name: string;
    require_app_registration?: boolean | null;
    start_date?: string | null;
    format_family?: string | null;
  };
}) {
  const [matches, setMatches] = useState<ReportMatch[]>([]);
  const [umpireNames, setUmpireNames] = useState<Record<string, string>>({});
  const [registered, setRegistered] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<FeedbackSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [exporting, setExporting] = useState<"csv" | "pdf" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await tournamentService.fetchTournamentReportPanelData(
        tournament.id,
        Boolean(tournament.require_app_registration),
      );
      setMatches(data.matches as ReportMatch[]);
      setUmpireNames(data.umpireNames);
      setFeedback(data.feedback.length ? summariseFeedback(data.feedback) : null);
      setRegistered(data.registered);
      setLoadError(false);
    } catch (error) {
      console.error("report load failed", error);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [tournament.id, tournament.require_app_registration]);

  useEffect(() => {
    load();
  }, [load]);

  const report = useMemo(() => computeReport(matches), [matches]);

  const exportCsv = async () => {
    setExporting("csv");
    try {
      await saveFile(`${fileSafe(tournament.name)}-matches.csv`, matchesToCsv(matches, umpireNames), "text/csv;charset=utf-8");
    } catch (e: any) {
      if (!/cancel/i.test(e?.message ?? "")) toast.error("Couldn't export CSV");
    } finally {
      setExporting(null);
    }
  };

  const exportPdf = async () => {
    setExporting("pdf");
    try {
      const pdf = await buildPdf(tournament.name, report, umpireNames, registered);
      await saveFile(
        `${fileSafe(tournament.name)}-report.pdf`,
        pdf.output("datauristring").split(",")[1],
        "application/pdf",
        true,
      );
    } catch (e: any) {
      if (!/cancel/i.test(e?.message ?? "")) toast.error("Couldn't export PDF");
    } finally {
      setExporting(null);
    }
  };

  if (loading) {
    return (
      <div className={`${cardCls} flex items-center justify-center py-10`}>
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" aria-label="Loading report" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className={`${cardCls} text-center py-8`}>
        <p className="text-sm text-muted-foreground mb-3">Couldn't load this tournament's matches.</p>
        <button type="button" onClick={load} className="inline-flex items-center gap-2 text-sm font-bold text-primary">
          <RefreshCw className="w-4 h-4" /> Retry
        </button>
      </div>
    );
  }

  const stats = [
    { icon: Users, label: "Players", value: report.players, sub: registered != null ? `${registered} registered` : undefined },
    { icon: BarChart3, label: "Matches", value: report.completed + report.walkovers, sub: `of ${report.totalMatches}` },
    { icon: Flag, label: "Walkovers", value: report.walkovers },
    { icon: Clock, label: "Avg length", value: report.avgMatchMins ? `${Math.round(report.avgMatchMins)}m` : "—" },
  ];

  return (
    <div className="space-y-5">
      <div className={cardCls}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h3 className="text-base font-black text-foreground">Wrap-up report</h3>
              <p className="text-xs text-muted-foreground">
                {report.remaining > 0
                  ? `${report.remaining} match${report.remaining === 1 ? "" : "es"} still to play — figures will update.`
                  : "All matches done. Winners appear on the Winners Wall once you archive the event."}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={exportCsv}
              disabled={!!exporting || matches.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border-strong px-3 py-2 text-xs font-bold hover:bg-muted disabled:opacity-50"
            >
              {exporting === "csv" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              CSV
            </button>
            <button
              type="button"
              onClick={exportPdf}
              disabled={!!exporting || matches.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-3 py-2 text-xs font-bold disabled:opacity-50"
            >
              {exporting === "pdf" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              PDF
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl bg-muted/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground uppercase tracking-wide">
                <s.icon className="w-3.5 h-3.5" /> {s.label}
              </div>
              <div className="mt-1 text-2xl font-black tabular-nums text-foreground">{s.value}</div>
              {s.sub && <div className="text-[11px] text-muted-foreground">{s.sub}</div>}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Courts {report.courtsUsed.join(", ") || "—"} · {fmtDateTime(report.firstStart)} → {fmtDateTime(report.lastEnd)} ·{" "}
          {formatNumber(report.totalPoints)} points played
        </p>
      </div>

      <div className={cardCls}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-sm font-black text-foreground">
            <Trophy className="w-4 h-4 text-gold" /> Results
          </h4>
          {/* Medals for individual events: the venue-screen ceremony and every certificate in one PDF. */}
          {(tournament.format_family ?? "").toUpperCase() !== "TEAM" && report.categories.some((c) => c.winner || c.third.length > 0) && (
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/tournaments/${encodeURIComponent(tournament.id)}/ceremony`}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground"
              >
                <PartyPopper className="w-4 h-4" aria-hidden /> Prize ceremony
              </Link>
              <PrintCertificatesButton tournament={{ id: tournament.id, name: tournament.name, start_date: tournament.start_date ?? null }} />
            </div>
          )}
        </div>
        {report.categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No matches yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {report.categories.map((c) => (
              <div key={c.category} className="rounded-xl border border-border p-3">
                <div className="flex items-center justify-between text-xs font-black uppercase tracking-wide text-gold">
                  <span className="flex items-center gap-1.5"><Medal className="w-3.5 h-3.5" /> {c.category}</span>
                  <span className="text-muted-foreground font-bold normal-case">{c.players} players</span>
                </div>
                {c.winner ? (
                  <div className="mt-2 space-y-0.5 text-sm">
                    <p className="font-bold text-foreground">🥇 {c.winner}</p>
                    {c.runnerUp && <p className="text-muted-foreground">🥈 {c.runnerUp}</p>}
                    {c.third.length > 0 && <p className="text-muted-foreground">🥉 {c.third.join(" / ")}</p>}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">Final not played yet</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {feedback && (
        <div className={cardCls}>
          <h4 className="flex items-center gap-2 text-sm font-black text-foreground mb-3">
            <Star className="w-4 h-4 text-gold" /> Player feedback
          </h4>
          {feedback.count === 0 ? (
            <p className="text-sm text-muted-foreground">
              No ratings yet. Players get a "How was it?" push two hours after you mark the tournament completed.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-5">
              <div className="text-center">
                <div className="text-4xl font-black tabular-nums">{feedback.average!.toFixed(1)}</div>
                <div className="text-xs text-muted-foreground">{feedback.count} rating{feedback.count === 1 ? "" : "s"}</div>
                <div className="mt-2 space-y-0.5">
                  {[5, 4, 3, 2, 1].map((n) => (
                    <div key={n} className="flex items-center gap-1.5 text-[11px] tabular-nums">
                      <span className="w-3">{n}</span>
                      <div className="w-24 h-1.5 rounded bg-muted overflow-hidden">
                        <div className="h-full bg-warning" style={{ width: `${(feedback.distribution[n - 1] / feedback.count) * 100}%` }} />
                      </div>
                      <span className="w-4 text-muted-foreground">{feedback.distribution[n - 1]}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="space-y-3 min-w-0">
                {feedback.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {feedback.tags.map((t) => (
                      <span key={t.tag} className="px-2 py-0.5 rounded-full bg-success/10 text-success text-xs font-bold">
                        {t.tag} · {t.count}
                      </span>
                    ))}
                  </div>
                )}
                {feedback.comments.length > 0 && (
                  <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                    {feedback.comments.map((c, i) => (
                      <li key={i} className="text-sm text-soft border-l-2 border-border-strong pl-2">
                        {c}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {(report.highlights.length > 0 || report.umpires.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {report.highlights.length > 0 && (
            <div className={cardCls}>
              <h4 className="flex items-center gap-2 text-sm font-black text-foreground mb-3">
                <Sparkles className="w-4 h-4 text-individual" /> Highlights
              </h4>
              <ul className="space-y-2">
                {report.highlights.map((h) => (
                  <li key={h.label} className="text-sm">
                    <span className="font-bold text-foreground">{h.label}</span>
                    <span className="text-muted-foreground"> · {h.detail}</span>
                    <div className="text-xs text-muted-foreground truncate">
                      {h.match.category}: {friendlySlotLabel(h.match.team1_label)} vs {friendlySlotLabel(h.match.team2_label)}
                      {h.match.score ? ` — ${h.match.score}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {report.umpires.length > 0 && (
            <div className={cardCls}>
              <h4 className="flex items-center gap-2 text-sm font-black text-foreground mb-3">
                <Flag className="w-4 h-4 text-success" /> Officials
              </h4>
              <ul className="space-y-1.5">
                {report.umpires.map((u) => (
                  <li key={u.id} className="flex justify-between text-sm">
                    <span className="text-soft">{umpireNames[u.id] ?? "Umpire"}</span>
                    <span className="font-bold tabular-nums">{u.matches}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
