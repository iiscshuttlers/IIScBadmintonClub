import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Clock3, QrCode } from "lucide-react";
import { courtKey, courtLabel } from "@/lib/matchView";
import { clockLabel, matchPlayerIds, nextUpForCourts, type ReadinessMatch } from "@/lib/matchReadiness";
import { courtCheckinPath } from "@/lib/tournamentRoutes";
import { getBaseShareUrl } from "@/lib/utils";
import { shiftSchedule, type TournamentReadiness } from "@/hooks/queries/useCheckins";
import { MatchCodeChip, SmallButton } from "./CheckinBits";
import { sidesLabel, useOfficialActions } from "./OfficialBoard";
import { istDayStart } from "@/lib/dates";
import { savePdf } from "@/lib/savePdf";

/**
 * Organiser court tools for match day:
 *   CourtsNextUp  what to put on each free court, one tap to put it on and call
 *   RunningLate   move a court's (or every court's) unstarted matches by N minutes
 *   CheckinQrCode one printable QR code for the venue; scanning checks a player in
 */

// ── Next up on each free court ──────────────────────────────────────────────

export function CourtsNextUp({ data, tournamentId }: { data: TournamentReadiness; tournamentId: string }) {
  const actions = useOfficialActions(tournamentId);
  const nextUp = useMemo(() => nextUpForCourts(data.ctx, data.board, data.free), [data.ctx, data.board, data.free]);
  const free = data.free;
  if (free.length === 0) return null;

  return (
    <section aria-label="Free courts" className="space-y-2 rounded-2xl border border-primary/50 bg-card p-3 sm:p-4" data-testid="courts-next-up">
      <h3 className="text-sm font-black text-foreground">
        {free.length === 1 ? `${courtLabel(free[0])} is free` : `${free.length} courts are free`}
      </h3>
      <ul className="space-y-2">
        {free.map((court) => {
          const up = nextUp[court];
          return (
            <li key={court} className="space-y-1.5 rounded-xl border border-border bg-background/60 p-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <strong className="shrink-0 text-[13px] text-foreground">{courtLabel(court)}</strong>
                {up ? (
                  <>
                    <MatchCodeChip code={up.match.match_code} />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{sidesLabel(up.match)}</span>
                  </>
                ) : (
                  <span className="text-[13px] text-muted-foreground">No match is ready for this court yet</span>
                )}
              </div>
              {up && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`text-[11px] font-bold ${up.ready ? "text-success" : "text-soft"}`}>{nextUpNote(data, up.match, up.ready, up.atThisCourt)}</span>
                  <SmallButton tone="primary" busy={actions.busyKey === `court:${up.match.id}`} onClick={() => actions.putOnCourt(up.match, court)}>
                    Put on {courtLabel(court)} &amp; call
                  </SmallButton>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function nextUpNote(data: TournamentReadiness, m: ReadinessMatch, ready: boolean, atThisCourt: number): string {
  const total = matchPlayerIds(m).length;
  const bits: string[] = [];
  if (ready) bits.push(total > 2 ? `All ${total} here` : "Both sides here");
  else if (total === 0) bits.push("Players aren't on the app, so call them in person");
  else bits.push(`${data.board.byMatch[m.id]?.hereCount ?? 0} of ${total} checked in`);
  if (atThisCourt > 0) bits.push(atThisCourt === total ? "waiting at this court" : `${atThisCourt} at this court`);
  if (m.scheduled_at) bits.push(`scheduled ${clockLabel(m.scheduled_at)}`);
  return bits.join(" · ");
}

// ── Running late ─────────────────────────────────────────────────────────────

const PRESETS = [10, 15, 30];

/** Waiting matches the shift would move (mirrors shift_tournament_schedule). */
export function matchesToShift(matches: ReadinessMatch[], court: string | null, now: number = Date.now()): ReadinessMatch[] {
  // Midnight in India: the database counts "today" in Asia/Kolkata.
  const from = istDayStart(now)!.getTime();
  const key = court ? courtKey(court)?.toLowerCase() : null;
  return matches.filter(
    (m) =>
      ["scheduled", "pending"].includes((m.status ?? "").toLowerCase()) &&
      !m.started_at &&
      !!m.scheduled_at &&
      Date.parse(m.scheduled_at) >= from &&
      (!key || courtKey(m.court_number)?.toLowerCase() === key),
  );
}

export function RunningLate({ data, tournamentId }: { data: TournamentReadiness; tournamentId: string }) {
  const qc = useQueryClient();
  const [court, setCourt] = useState<string>("");
  const [mins, setMins] = useState("15");
  const [earlier, setEarlier] = useState(false);
  const [busy, setBusy] = useState(false);
  const courts = data.courts.map((c) => c.court);
  const affected = useMemo(() => matchesToShift(data.matches, court || null, data.now), [data.matches, court, data.now]);
  const n = Math.round(Number(mins));
  const valid = Number.isFinite(n) && n >= 1 && n <= 240;
  const where = court ? courtLabel(court) : "all courts";
  const onWhere = court ? ` on ${courtLabel(court)}` : "";

  const apply = async () => {
    if (!valid || affected.length === 0) return;
    setBusy(true);
    try {
      const step = earlier ? -n : n;
      const res = await shiftSchedule(tournamentId, step, court || null);
      toast.success(`Moved ${res.moved} match${res.moved === 1 ? "" : "es"} on ${where} ${n} min ${earlier ? "earlier" : "later"}`, {
        description: "Players on the app will get their new time.",
        duration: 10000,
        // Moves the same (still unstarted) matches back by the same amount.
        action: res.moved > 0 ? {
          label: "Undo",
          onClick: async () => {
            try {
              const back = await shiftSchedule(tournamentId, -step, court || null);
              toast.success(`Moved ${back.moved} match${back.moved === 1 ? "" : "es"} back`);
              void qc.invalidateQueries({ queryKey: ["tournament_matches"] });
            } catch (err: any) {
              toast.error(err?.message || "Couldn't undo the move");
            }
          },
        } : undefined,
      });
      void qc.invalidateQueries({ queryKey: ["tournament_matches"] });
    } catch (e: any) {
      const msg = String(e?.message ?? "");
      toast.error(/court_conflict/.test(msg) ? "Nothing was moved: a match would overlap another one on the same court. Try fewer minutes." : msg || "Couldn't move the schedule");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Running late" className="space-y-2.5 rounded-2xl border border-border bg-card p-3 sm:p-4" data-testid="running-late">
      <h3 className="flex items-center gap-1.5 text-sm font-black text-foreground">
        <Clock3 className="h-4 w-4 text-warning" aria-hidden /> Running late?
      </h3>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-[11px] font-bold text-muted-foreground">
          Court
          <select
            aria-label="Court to move"
            value={court}
            onChange={(e) => setCourt(e.target.value)}
            className="min-h-[44px] rounded-xl border border-border-strong bg-background px-2 text-sm text-foreground"
          >
            <option value="">All courts</option>
            {courts.map((c) => (
              <option key={c} value={c}>
                {courtLabel(c)}
              </option>
            ))}
          </select>
        </label>
        <div role="group" aria-label="Direction" className="flex overflow-hidden rounded-xl border border-border-strong">
          {[false, true].map((e) => (
            <button
              key={String(e)}
              type="button"
              aria-pressed={earlier === e}
              onClick={() => setEarlier(e)}
              className={`min-h-[44px] px-3 text-xs font-black ${earlier === e ? "bg-primary text-primary-foreground" : "bg-card text-soft"}`}
            >
              {e ? "Earlier" : "Later"}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-[11px] font-bold text-muted-foreground">
          Minutes
          <input
            aria-label="Minutes to move"
            type="number"
            inputMode="numeric"
            min={1}
            max={240}
            value={mins}
            onChange={(e) => setMins(e.target.value)}
            className="min-h-[44px] w-20 rounded-xl border border-border-strong bg-background px-2 text-sm text-foreground"
          />
        </label>
        <div className="flex gap-1">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setMins(String(p))}
              className="min-h-[44px] rounded-xl border border-border px-2.5 text-xs font-bold text-soft"
            >
              {p}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {affected.length === 0
            ? `No match${onWhere} is waiting to be played today with a time set.`
            : `${affected.length} match${affected.length === 1 ? "" : "es"}${onWhere} ${affected.length === 1 ? "hasn't" : "haven't"} started yet. Players on the app will get their new time.`}
        </span>
        <SmallButton tone="warning" busy={busy} disabled={!valid || affected.length === 0} onClick={() => void apply()}>
          Move {affected.length === 1 ? "1 match" : `${affected.length} matches`}
          {valid ? ` ${n} min ${earlier ? "earlier" : "later"}` : ""}
        </SmallButton>
      </div>
    </section>
  );
}

// ── Check-in QR code ──────────────────────────────────────────────────────────

/** The one QR code for the whole venue: scanning it checks a player in. */
export function checkinQrUrl(tournamentId: string): string {
  return `${getBaseShareUrl()}${courtCheckinPath(tournamentId)}`;
}

export function CheckinQrCode({ tournamentId, tournamentName }: { tournamentId: string; tournamentName?: string | null }) {
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      const [{ jsPDF }, QR] = await Promise.all([import("jspdf"), import("qrcode")]);
      const url = checkinQrUrl(tournamentId);
      const png = await QR.toDataURL(url, { margin: 1, width: 900, errorCorrectionLevel: "M" });
      const doc = new jsPDF({ unit: "mm", format: "a4" });
      const W = doc.internal.pageSize.getWidth();
      doc.setFont("helvetica", "bold");
      doc.setFontSize(40);
      doc.text("Check in here", W / 2, 38, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(14);
      if (tournamentName) doc.text(tournamentName, W / 2, 50, { align: "center" });
      const size = 140;
      doc.addImage(png, "PNG", (W - size) / 2, 62, size, size);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text("Scan with your phone camera or the club app", W / 2, 220, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(12);
      doc.text("You're checked in at your match's court. Tap another court if you're elsewhere.", W / 2, 230, { align: "center" });
      doc.setFontSize(8);
      doc.text(url, W / 2, 285, { align: "center" });
      await savePdf(doc, `check-in-qr${tournamentName ? `-${tournamentName.replace(/[^\w-]+/g, "-")}` : ""}.pdf`);
    } catch (e: any) {
      toast.error(e?.message || "Couldn't make the QR code");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Check-in QR code" className="space-y-2.5 rounded-2xl border border-border bg-card p-3 sm:p-4" data-testid="checkin-qr-code">
      <h3 className="flex items-center gap-1.5 text-sm font-black text-foreground">
        <QrCode className="h-4 w-4 text-primary" aria-hidden /> Check-in QR code
      </h3>
      <p className="text-xs text-muted-foreground">
        One code for every court. Print it and stick it up at the venue. A player who scans it is checked in at their match's court, and can tap another court if they're elsewhere.
      </p>
      <SmallButton tone="primary" busy={busy} onClick={() => void download()}>
        Download QR code (PDF)
      </SmallButton>
    </section>
  );
}
