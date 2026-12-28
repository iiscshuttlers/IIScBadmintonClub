import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Loader2, Wrench } from "lucide-react";
import { AdminPanel, AdminEmptyState, AdminLoading } from "./AdminPanel";
import { useCourtReportPhotos, useCourtReports, useRefreshCourtReports } from "@/hooks/queries/useCourtReports";
import { resolveCourtReport } from "@/services/courtReports";
import { NOTE_MAX, closedLabel, courtLabel, type CourtReport } from "@/lib/courtReports";
import { formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

/**
 * Admin → Content & inbox → Court reports: problems members reported in
 * Club → Courts. Mark one Fixed (the reporter gets an alert) or Not a
 * problem (a quiet note in their bell).
 */
export function CourtReportsPanel() {
  const q = useCourtReports(true);
  const [view, setView] = useState<"open" | "closed">("open");
  const reports = useMemo(() => q.data?.reports ?? [], [q.data]);
  const paths = useMemo(() => reports.map((r) => r.photo_path).filter((p): p is string => !!p), [reports]);
  const photos = useCourtReportPhotos(paths).data ?? {};

  const open = reports.filter((r) => r.status === "open");
  const closed = reports.filter((r) => r.status !== "open");
  const shown = view === "open" ? open : closed;

  return (
    <AdminPanel
      title="Court reports"
      description="Problems members reported in Club → Courts. The reporter hears back when you mark one fixed."
      icon={Wrench}
    >
      {q.isLoading ? (
        <AdminLoading label="Loading reports…" />
      ) : q.isError ? (
        <AdminEmptyState title="Couldn't load the reports" description={q.error instanceof Error ? q.error.message : undefined} />
      ) : !q.data?.available ? (
        <AdminEmptyState
          icon={Wrench}
          title="Court reports aren't switched on yet"
          description="They start working once migration 20261222170000_court_problem_reports is applied."
        />
      ) : (
        <div className="space-y-4">
          <div role="group" aria-label="Which reports" className="flex gap-1.5">
            {([
              ["open", `Open (${open.length})`],
              ["closed", `Closed, last 60 days (${closed.length})`],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                onClick={() => setView(id)}
                className={cn(
                  "min-h-[44px] rounded-full border px-4 text-xs font-bold transition-colors",
                  view === id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <AdminEmptyState
              icon={Check}
              title={view === "open" ? "Nothing open" : "Nothing closed lately"}
              description={view === "open" ? "Members haven't reported any court problems." : undefined}
            />
          ) : (
            <ul className="space-y-3">
              {shown.map((r) => (
                <ReportCard key={r.id} report={r} photoUrl={r.photo_path ? photos[r.photo_path] : undefined} />
              ))}
            </ul>
          )}
        </div>
      )}
    </AdminPanel>
  );
}

function ReportCard({ report: r, photoUrl }: { report: CourtReport; photoUrl?: string }) {
  const refresh = useRefreshCourtReports();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"fixed" | "not" | null>(null);

  const close = async (fixed: boolean) => {
    setBusy(fixed ? "fixed" : "not");
    try {
      await resolveCourtReport(r.id, fixed, note);
      toast.success(fixed ? "Marked fixed. The member was told." : "Closed as not a problem.");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-warning/15 px-2 py-0.5 font-black text-warning">{courtLabel(r.court)}</span>
            <span className="font-bold text-foreground">{r.reporter_name ?? "A member"}</span>
            <span className="text-muted-foreground">{formatRelative(r.created_at)}</span>
          </p>
          <p className="text-sm text-foreground break-words">{r.description}</p>
          {r.status !== "open" && (
            <p className="text-xs text-muted-foreground">
              {closedLabel(r)}
              {r.resolved_at ? ` · ${formatRelative(r.resolved_at)}` : ""}
              {r.resolution_note ? ` · “${r.resolution_note}”` : ""}
            </p>
          )}
        </div>
        {photoUrl && (
          <a href={photoUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 overflow-hidden rounded-xl border border-border">
            <img src={photoUrl} alt={`Photo of the problem on ${courtLabel(r.court)}`} className="h-20 w-20 object-cover" loading="lazy" />
          </a>
        )}
      </div>

      {r.status === "open" && (
        <>
          <label className="block text-xs font-bold text-soft">
            Note to the member (optional)
            <input
              value={note}
              maxLength={NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 w-full min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => close(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground disabled:opacity-60"
            >
              {busy === "fixed" ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Check className="w-4 h-4" aria-hidden />} Fixed
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => close(false)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border px-4 text-sm font-black text-foreground disabled:opacity-60"
            >
              {busy === "not" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Not a problem
            </button>
          </div>
        </>
      )}
    </li>
  );
}
