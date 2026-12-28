import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Camera, Check, ImagePlus, Loader2, Wrench, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useCourtReportPhotos, useCourtReports, useRefreshCourtReports } from "@/hooks/queries/useCourtReports";
import { reportCourtProblem } from "@/services/courtReports";
import {
  COURT_CHOICES,
  DESCRIPTION_MAX,
  MAX_OPEN_PER_MEMBER,
  canReportMore,
  closedLabel,
  courtLabel,
  descriptionProblem,
  openOnCourt,
  type CourtReport,
} from "@/lib/courtReports";
import { formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

/**
 * Club → Courts: "Report a problem" for signed-in members, and the open
 * reports so nobody reports the same thing twice. Renders nothing for
 * visitors, or until the migration (20261222170000) is applied.
 */
export function CourtProblemReports() {
  const { session, profile } = useAuth();
  const q = useCourtReports(false);
  const [reporting, setReporting] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);

  const reports = useMemo(() => q.data?.reports ?? [], [q.data]);
  const photoPaths = useMemo(() => reports.map((r) => r.photo_path).filter((p): p is string => !!p), [reports]);
  const photos = useCourtReportPhotos(photoPaths).data ?? {};

  if (!session || !q.data?.available) return null;

  const open = reports.filter((r) => r.status === "open");
  const myClosed = reports.filter((r) => r.mine && r.status !== "open");
  const canReport = !!profile?.id && canReportMore(reports);

  return (
    <section aria-labelledby="court-problems-title" className="py-6 bg-card">
      <div className="container mx-auto px-4 max-w-6xl">
        <div className="rounded-3xl border border-border-strong bg-muted p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="court-problems-title" className="flex items-center gap-2 text-lg font-black text-foreground">
                <Wrench className="w-5 h-5 text-warning" aria-hidden /> Court problems
              </h2>
              <p className="text-sm text-muted-foreground">
                A torn net, a slippery patch, a light out? Tell the admins.
              </p>
            </div>
            {canReport && (
              <button
                type="button"
                onClick={() => setReporting(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground"
              >
                <Wrench className="w-4 h-4" aria-hidden /> Report a problem
              </button>
            )}
          </div>

          {profile?.id && !canReport && (
            <p className="text-xs text-muted-foreground">
              You have {MAX_OPEN_PER_MEMBER} open reports. You can send another once an admin closes one.
            </p>
          )}

          {open.length === 0 ? (
            <p className="text-sm text-soft">No open problems right now.</p>
          ) : (
            <ul className="space-y-2" aria-label="Open court problems">
              {open.map((r) => (
                <ReportRow key={r.id} report={r} photoUrl={r.photo_path ? photos[r.photo_path] : undefined} onPhoto={setViewing} />
              ))}
            </ul>
          )}

          {myClosed.length > 0 && (
            <ul className="space-y-1" aria-label="Your recent reports">
              {myClosed.map((r) => (
                <li key={r.id} className="flex items-start gap-2 text-xs text-muted-foreground">
                  <Check className="mt-0.5 w-3.5 h-3.5 shrink-0 text-success" aria-hidden />
                  <span className="min-w-0">
                    <span className="font-bold text-soft">{closedLabel(r)}:</span> {courtLabel(r.court)}, “{r.description}”
                    {r.resolution_note ? ` · ${r.resolution_note}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {profile?.id && session.user?.id && (
        <ReportDialog
          open={reporting}
          authUserId={session.user.id}
          playerId={profile.id}
          reports={reports}
          onClose={() => setReporting(false)}
        />
      )}

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Photo</DialogTitle>
            <DialogDescription>Sent with a court problem report.</DialogDescription>
          </DialogHeader>
          {viewing && (
            <img src={viewing} alt="Photo of the reported problem" className="w-full max-h-[70vh] rounded-2xl object-contain bg-muted" />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ReportRow({ report: r, photoUrl, onPhoto }: { report: CourtReport; photoUrl?: string; onPhoto: (url: string) => void }) {
  return (
    <li className="flex items-start gap-3 rounded-2xl border border-border bg-card p-3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-warning/15 px-2 py-0.5 font-black text-warning">{courtLabel(r.court)}</span>
          <span className="text-muted-foreground">Reported {formatRelative(r.created_at)}</span>
          {r.mine && <span className="rounded-full bg-you/15 px-2 py-0.5 font-bold text-you">Yours</span>}
        </p>
        <p className="text-sm text-foreground break-words">{r.description}</p>
      </div>
      {photoUrl && (
        <button
          type="button"
          onClick={() => onPhoto(photoUrl)}
          className="shrink-0 overflow-hidden rounded-xl border border-border"
          aria-label={`See the photo for ${courtLabel(r.court)}`}
        >
          <img src={photoUrl} alt="" className="h-14 w-14 object-cover" loading="lazy" />
        </button>
      )}
    </li>
  );
}

function ReportDialog({
  open,
  authUserId,
  playerId,
  reports,
  onClose,
}: {
  open: boolean;
  authUserId: string;
  playerId: string;
  reports: CourtReport[];
  onClose: () => void;
}) {
  const refresh = useRefreshCourtReports();
  const [court, setCourt] = useState<number | null | undefined>(undefined);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const reset = () => {
    setCourt(undefined);
    setText("");
    setPhoto(null);
  };

  const picked = court !== undefined;
  const problem = descriptionProblem(text);
  const already = picked ? openOnCourt(reports, court ?? null) : [];

  const send = async () => {
    if (!picked || problem || busy) return;
    setBusy(true);
    try {
      await reportCourtProblem({ authUserId, playerId, court: court ?? null, description: text, photo });
      toast.success("Sent. The admins have been told.");
      reset();
      onClose();
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send the report.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Report a court problem</DialogTitle>
          <DialogDescription>The admins get your note and mark it fixed when it's sorted.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-foreground">Where?</legend>
            <div className="flex flex-wrap gap-2">
              {COURT_CHOICES.map((c) => {
                const active = picked && (court ?? null) === c.value;
                return (
                  <button
                    key={c.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCourt(c.value)}
                    className={cn(
                      "min-h-[44px] rounded-full border px-4 text-sm font-bold transition-colors",
                      active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-soft hover:border-primary/50",
                    )}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {already.length > 0 && (
            <div className="rounded-2xl border border-warning/40 bg-warning/10 p-3 text-xs text-soft">
              <p className="font-bold text-foreground">Already reported here:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {already.slice(0, 3).map((r) => (
                  <li key={r.id} className="break-words">“{r.description}”</li>
                ))}
              </ul>
            </div>
          )}

          <label className="block text-sm font-bold text-foreground">
            What's wrong?
            <textarea
              value={text}
              maxLength={DESCRIPTION_MAX}
              rows={4}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. The net on court 2 is torn near the post"
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal text-foreground"
            />
            <span className="mt-1 block text-right text-xs font-normal text-muted-foreground">
              {text.trim().length}/{DESCRIPTION_MAX}
            </span>
          </label>

          <div>
            {preview ? (
              <div className="relative w-fit">
                <img src={preview} alt="Photo to send" className="h-24 rounded-xl border border-border object-cover" />
                <button
                  type="button"
                  onClick={() => setPhoto(null)}
                  aria-label="Remove the photo"
                  className="absolute -right-2 -top-2 inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-foreground"
                >
                  <X className="w-4 h-4" aria-hidden />
                </button>
              </div>
            ) : (
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border-strong px-4 text-sm font-bold text-soft hover:border-primary/50">
                <ImagePlus className="w-4 h-4" aria-hidden /> Add a photo (optional)
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    setPhoto(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-border px-4 text-sm font-bold text-foreground disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !picked || !!problem}
              onClick={send}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : photo ? <Camera className="w-4 h-4" aria-hidden /> : null}
              Send report
            </button>
          </div>
          {!picked && <p className="text-xs text-muted-foreground">Pick a court, or "Venue / other".</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
