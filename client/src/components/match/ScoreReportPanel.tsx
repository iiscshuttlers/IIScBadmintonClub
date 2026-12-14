import { useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Check, Flag, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useMatchScoreReports, useRefreshMatchRequests } from "@/hooks/queries/useMatchRequests";
import { reportMatchScore, resolveScoreReport, type ScoreReport } from "@/services/tournament/matchRequests";
import { tournamentManagePath } from "@/lib/tournamentRoutes";
import { formatRelative } from "@/lib/dates";
import type { MatchView } from "@/lib/matchView";

const NOTE_MAX = 500;

function ownStatus(r: ScoreReport): string {
  const extra = r.resolution_note ? ` ${r.resolution_note}` : "";
  switch (r.status) {
    case "open":
      return `You reported this score ${formatRelative(r.created_at)}. The organisers and referees have been told.`;
    case "fixed":
      return `Thanks: the score was corrected.${extra}`;
    default:
      return `The organisers checked and kept the score.${extra}`;
  }
}

/**
 * "Score looks wrong?" on a finished match. Signed-in members send a note to
 * the tournament's organisers and referees; officials see open reports here,
 * fix the result in the Tournament Manager and close the report.
 */
export function ScoreReportPanel({
  view,
  tournamentId,
  myPlayerId,
}: {
  view: MatchView;
  tournamentId: string;
  myPlayerId: string | null | undefined;
}) {
  const finished = view.state === "completed" || view.state === "walkover";
  const q = useMatchScoreReports(view.id, finished);
  const refresh = useRefreshMatchRequests();
  const [reporting, setReporting] = useState(false);

  if (!finished || !q.data?.available) return null;
  const mine = myPlayerId ? q.data.reports.filter((r) => r.reported_by === myPlayerId) : [];
  const latestMine = mine[0] ?? null;
  const openForOfficials = q.data.canResolve ? q.data.reports.filter((r) => r.status === "open") : [];
  const canReport = !!myPlayerId && latestMine?.status !== "open";

  return (
    <div className="space-y-3">
      {openForOfficials.length > 0 && (
        <section aria-label="Score reports" className="bg-card rounded-3xl border border-warning/40 shadow-sm p-5 sm:p-6 space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-black text-foreground">
            <Flag className="w-4 h-4 text-warning" aria-hidden /> Score reported as wrong ({openForOfficials.length})
          </h2>
          <ul className="space-y-3">
            {openForOfficials.map((r) => (
              <OfficialReport key={r.id} report={r} scoreNow={view.scoreText ?? null} onDone={() => refresh(true)} />
            ))}
          </ul>
          <Link
            href={`${tournamentManagePath(tournamentId)}&tab=matches`}
            className="inline-flex min-h-[44px] items-center text-sm font-black text-primary underline underline-offset-2"
          >
            Correct the result in the Tournament Manager
          </Link>
        </section>
      )}

      {latestMine && <p className="px-1 text-sm text-soft">{ownStatus(latestMine)}</p>}

      {canReport && (
        <>
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-sm font-bold text-muted-foreground hover:text-primary underline underline-offset-2"
          >
            <Flag className="w-4 h-4" aria-hidden /> Score looks wrong? Tell the organisers
          </button>
          <ReportDialog
            open={reporting}
            view={view}
            myPlayerId={myPlayerId!}
            onClose={() => setReporting(false)}
            onSent={() => {
              setReporting(false);
              refresh();
            }}
          />
        </>
      )}
    </div>
  );
}

function OfficialReport({ report: r, scoreNow, onDone }: { report: ScoreReport; scoreNow: string | null; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"fixed" | "dismissed" | null>(null);
  const close = async (fixed: boolean) => {
    setBusy(fixed ? "fixed" : "dismissed");
    try {
      await resolveScoreReport(r.id, fixed, note);
      toast.success(fixed ? "Marked fixed. The player was told." : "Dismissed. The player was told.");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <li className="rounded-2xl border border-border bg-muted/40 p-3 space-y-2 text-sm">
      <p className="text-foreground">
        <span className="font-black">{r.reporter_name ?? "A player"}</span>{" "}
        <span className="text-muted-foreground">· {formatRelative(r.created_at)}</span>
      </p>
      <p className="text-foreground">“{r.note}”</p>
      <p className="text-xs text-muted-foreground">
        Score when reported: {r.score_seen || "none"}
        {scoreNow && scoreNow !== r.score_seen ? ` · now: ${scoreNow}` : ""}
      </p>
      <label className="block text-xs font-bold text-soft">
        Note to the player (optional)
        <input
          value={note}
          maxLength={300}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1 w-full min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm text-foreground"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!!busy}
          onClick={() => close(true)}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-black disabled:opacity-60"
        >
          {busy === "fixed" ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Check className="w-4 h-4" aria-hidden />} Fixed
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => close(false)}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-border text-sm font-black text-foreground disabled:opacity-60"
        >
          {busy === "dismissed" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Score is right
        </button>
      </div>
    </li>
  );
}

function ReportDialog({
  open,
  view,
  myPlayerId,
  onClose,
  onSent,
}: {
  open: boolean;
  view: MatchView;
  myPlayerId: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 5;
  const send = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      const res = await reportMatchScore(view.id, myPlayerId, note.trim());
      toast.success(res.already ? "You've already reported this match." : "Sent. The organisers and referees have been told.");
      setNote("");
      onSent();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send the report.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Report a wrong score</DialogTitle>
          <DialogDescription>
            {view.sides[0].label} vs {view.sides[1].label}
            {view.scoreText ? ` · shown as ${view.scoreText}` : ""}. The organisers and referees get your note and fix the result if it's wrong.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm font-bold text-foreground">
            What looks wrong?
            <textarea
              value={note}
              maxLength={NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="e.g. The second game was 21-19, not 21-17"
              className="mt-1 w-full rounded-xl border border-border bg-background p-2 text-sm text-foreground"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="min-h-[44px] px-4 text-sm font-bold text-muted-foreground">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !ok}
              onClick={send}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-black disabled:opacity-60"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Send report
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
