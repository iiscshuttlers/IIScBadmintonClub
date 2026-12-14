import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { X, MapPin, Megaphone, SkipForward, ShieldCheck, Undo2, UserRoundCog, Flag, ExternalLink, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import { courtKey, courtLabel } from "@/lib/matchView";
import { friendlySlotLabel } from "@/lib/slotLabel";
import { fromDateTimeInputValue, toDateTimeInputValue } from "@/lib/dates";
import { matchPath } from "@/lib/tournamentRoutes";
import { callPlayers } from "@/hooks/queries/useCheckins";
import {
  adminUpdateTournamentMatch,
  recordTournamentWalkover,
  submitTournamentMatch,
  undoTournamentMatch,
} from "@/services/tournamentService";
import { fetchTournamentOfficials } from "@/services/tournament/officials";
import { setTournamentMatchResultNote, transferMatchScorer, MatchService } from "@/services/matchService";
import { MatchCorrectionDialog } from "@/components/admin/MatchCorrectionDialog";

export interface ActionSheetMatch {
  id: string;
  tournament_id: string;
  status: string;
  match_code?: string | null;
  category?: string | null;
  round_name?: string | null;
  team1_label?: string | null;
  team2_label?: string | null;
  court_number?: string | null;
  scheduled_at?: string | null;
  umpired_by?: string | null;
}

/** Numbered courts are stored as "C<n>" (bulk scheduling does the same). */
function storedCourt(raw: string): string | null {
  const key = courtKey(raw);
  if (!key) return null;
  return /^\d+$/.test(key) ? `C${key}` : key;
}

const btn = "inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-sm font-bold transition disabled:opacity-50";

/**
 * Everything an organiser or referee does to one match on the day, in one
 * sheet: court and time, call the players, walkover or retirement, correct or
 * undo a result, and hand the scoring to another official. Each action goes
 * through the same server checks as elsewhere, so a button the caller may not
 * use fails with the server's message.
 */
export function MatchActionSheet({
  match,
  open,
  onClose,
  onChanged,
  canUndo = false,
}: {
  match: ActionSheetMatch | null;
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
  /** Organisers and admins (undo_tournament_match checks the same). */
  canUndo?: boolean;
}) {
  const qc = useQueryClient();
  const { session } = useAuth();
  const { confirm } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [court, setCourt] = useState("");
  const [at, setAt] = useState("");
  const [retireOpen, setRetireOpen] = useState(false);
  const [retireWinner, setRetireWinner] = useState<1 | 2>(1);
  const [retireScore, setRetireScore] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [scorerTo, setScorerTo] = useState("");

  useEffect(() => {
    if (!match) return;
    setCourt(courtKey(match.court_number) ?? "");
    setAt(match.scheduled_at ? toDateTimeInputValue(match.scheduled_at) : "");
    setRetireOpen(false);
    setRetireScore("");
    setScorerTo("");
  }, [match?.id, open]);

  const officials = useQuery({
    queryKey: ["tournament_officials", match?.tournament_id],
    enabled: open && !!match?.tournament_id,
    staleTime: 60_000,
    queryFn: () => fetchTournamentOfficials(match!.tournament_id),
  });

  if (!open || !match) return null;

  const t1 = friendlySlotLabel(match.team1_label ?? "Side 1");
  const t2 = friendlySlotLabel(match.team2_label ?? "Side 2");
  const decided = match.status === "completed" || match.status === "walkover";
  const live = match.status === "in_progress";
  const hasSides = !!match.team1_label && !!match.team2_label;

  const done = (message: string) => {
    toast.success(message);
    void qc.invalidateQueries({ queryKey: ["tournament_matches"] });
    void qc.invalidateQueries({ queryKey: ["court_calls", match.tournament_id] });
    onChanged?.();
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e: any) {
      toast.error(e?.message || "That didn't work");
    } finally {
      setBusy(null);
    }
  };

  const saveSlot = () =>
    run("slot", async () => {
      const patch: Record<string, unknown> = { reminder_sent: false };
      const c = court.trim() ? storedCourt(court) : null;
      if (court.trim() && !c) throw new Error("Type a court number or name");
      patch.court_number = c;
      if (at) {
        const iso = fromDateTimeInputValue(at);
        if (!iso) throw new Error("Pick a valid time");
        patch.scheduled_at = iso;
      }
      await adminUpdateTournamentMatch(match.id, patch as never, "Court and time from the match sheet");
      done(`${match.match_code ?? "Match"}: ${c ? courtLabel(c) : "no court"}${at ? ` at ${at.slice(11)}` : ""}`);
    });

  const call = () =>
    run("call", async () => {
      const res = await callPlayers(match.id);
      done(`Called ${res.notified ?? 0} player${res.notified === 1 ? "" : "s"} to the court`);
    });

  const walkover = async (side: 0 | 1 | 2) => {
    const ok = await confirm({
      title: side === 0 ? "Record a double walkover?" : "Record a walkover?",
      description: side === 0
        ? `Neither ${t1} nor ${t2} turned up. Nobody advances.`
        : `${side === 1 ? t1 : t2} advances; ${side === 1 ? t2 : t1} didn't show.`,
      confirmLabel: side === 0 ? "Double walkover" : `Walkover to ${side === 1 ? t1 : t2}`,
      confirmVariant: "danger",
    });
    if (!ok) return;
    await run(`wo${side}`, async () => {
      await recordTournamentWalkover({ p_match_id: match.id, p_winner_side: side, p_umpire_id: null });
      done(side === 0 ? "Double walkover recorded" : `Walkover: ${side === 1 ? t1 : t2} advances`);
      onClose();
    });
  };

  const retire = () =>
    run("retire", async () => {
      const sets = retireScore.split(/[,\s]+/).map((s) => s.trim()).filter((s) => /^\d{1,2}-\d{1,2}$/.test(s));
      if (sets.length === 0) throw new Error("Type the score so far, e.g. 21-15, 8-3");
      const { data: row, error } = await supabase
        .from("tournament_matches")
        .select("result_revision")
        .eq("id", match.id)
        .maybeSingle();
      if (error) throw error;
      await submitTournamentMatch({
        p_match_id: match.id,
        p_winner_side: retireWinner,
        p_score: sets.join(", "),
        p_sets: sets,
        p_umpire_id: session?.user?.id ?? null,
        p_expected_revision: (row as { result_revision?: number } | null)?.result_revision ?? 0,
      });
      await setTournamentMatchResultNote(match.id, "retired").catch(() => {});
      await MatchService.removeLiveMatch(match.id).catch(() => {});
      done(`${retireWinner === 1 ? t2 : t1} retired: ${retireWinner === 1 ? t1 : t2} advances`);
      onClose();
    });

  const undo = async () => {
    const ok = await confirm({
      title: "Undo this result?",
      description: "The score (or walkover) is cleared, the next round's slot goes back to \"Winner of …\" and the match is scheduled again.",
      confirmLabel: "Undo result",
      confirmVariant: "danger",
    });
    if (!ok) return;
    await run("undo", async () => {
      await undoTournamentMatch(match.id);
      done("Result undone");
      onClose();
    });
  };

  const moveScorer = (to: string | null) =>
    run("scorer", async () => {
      const res = await transferMatchScorer(match.id, to);
      done(to ? `Scoring handed to ${res.scorer_name || "the official"}` : "Scorer released: any official can pick the match up");
    });

  const officialRows = (officials.data ?? []) as { user_id: string; role: string; user?: { full_name?: string | null } | null }[];
  const scorerName = officialRows.find((o) => o.user_id === match.umpired_by)?.user?.full_name;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-background/70 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Match ${match.match_code ?? ""} actions`}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-card p-4 shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="match-action-sheet"
      >
        <div className="mb-3 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">
              {[match.category, match.match_code, match.round_name].filter(Boolean).join(" · ")}
            </p>
            <p className="truncate text-base font-black text-foreground">{t1} <span className="text-muted-foreground">vs</span> {t2}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-muted-foreground hover:bg-muted" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        {!decided && (
          <section className="space-y-2 border-t border-border py-3" aria-label="Court and time">
            <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-muted-foreground"><MapPin className="h-3.5 w-3.5" /> Court and time</p>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={court}
                onChange={(e) => setCourt(e.target.value)}
                placeholder="Court (e.g. 2)"
                inputMode="text"
                className="min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm"
                aria-label="Court"
              />
              <input
                type="datetime-local"
                value={at}
                onChange={(e) => setAt(e.target.value)}
                className="min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm"
                aria-label="Time (IST)"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={saveSlot} disabled={!!busy} className={`${btn} border-primary bg-primary text-primary-foreground`}>
                {busy === "slot" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />} Save
              </button>
              {hasSides && (
                <button type="button" onClick={call} disabled={!!busy} className={`${btn} border-border-strong text-foreground`}>
                  {busy === "call" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />} Call players
                </button>
              )}
            </div>
          </section>
        )}

        {!decided && hasSides && (
          <section className="space-y-2 border-t border-border py-3" aria-label="No-show or retirement">
            <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-muted-foreground"><SkipForward className="h-3.5 w-3.5" /> No-show or retirement</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => walkover(1)} disabled={!!busy} className={`${btn} border-border-strong text-foreground`}>W/O → {t1}</button>
              <button type="button" onClick={() => walkover(2)} disabled={!!busy} className={`${btn} border-border-strong text-foreground`}>W/O → {t2}</button>
              <button type="button" onClick={() => walkover(0)} disabled={!!busy} className={`${btn} border-danger/40 text-danger`}>Double W/O</button>
              <button type="button" onClick={() => setRetireOpen((v) => !v)} disabled={!!busy} className={`${btn} border-border-strong text-foreground`} aria-expanded={retireOpen}>
                <Flag className="h-4 w-4" /> Retirement…
              </button>
            </div>
            {retireOpen && (
              <div className="space-y-2 rounded-2xl border border-border bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">Who goes through, and the score when play stopped (shown with "ret.").</p>
                <div className="flex gap-2">
                  {([1, 2] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setRetireWinner(s)}
                      aria-pressed={retireWinner === s}
                      className={`${btn} flex-1 justify-center ${retireWinner === s ? "border-primary bg-primary/10 text-primary" : "border-border text-soft"}`}
                    >
                      {s === 1 ? t1 : t2}
                    </button>
                  ))}
                </div>
                <input
                  value={retireScore}
                  onChange={(e) => setRetireScore(e.target.value)}
                  placeholder="Score so far, e.g. 21-15, 8-3"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-background px-3 text-sm"
                  aria-label="Score so far"
                />
                <button type="button" onClick={retire} disabled={!!busy} className={`${btn} border-primary bg-primary text-primary-foreground`}>
                  {busy === "retire" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flag className="h-4 w-4" />} Record retirement
                </button>
              </div>
            )}
          </section>
        )}

        {(live || (!decided && match.umpired_by)) && (
          <section className="space-y-2 border-t border-border py-3" aria-label="Scorer">
            <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-muted-foreground"><UserRoundCog className="h-3.5 w-3.5" /> Scorer</p>
            <p className="text-sm text-soft">{match.umpired_by ? `Scored by ${scorerName || "an official"}` : "Nobody is scoring this match yet."}</p>
            <div className="flex flex-wrap gap-2">
              <select
                value={scorerTo}
                onChange={(e) => setScorerTo(e.target.value)}
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-border bg-background px-2 text-sm"
                aria-label="Hand scoring to"
              >
                <option value="">Hand to…</option>
                {session?.user?.id && <option value={session.user.id}>Me</option>}
                {officialRows
                  .filter((o) => o.user_id !== session?.user?.id)
                  .map((o) => (
                    <option key={`${o.user_id}-${o.role}`} value={o.user_id}>
                      {o.user?.full_name || "Official"} ({o.role.toLowerCase()})
                    </option>
                  ))}
              </select>
              <button type="button" onClick={() => scorerTo && moveScorer(scorerTo)} disabled={!scorerTo || !!busy} className={`${btn} border-primary bg-primary text-primary-foreground`}>
                {busy === "scorer" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRoundCog className="h-4 w-4" />} Hand over
              </button>
              {match.umpired_by && (
                <button type="button" onClick={() => moveScorer(null)} disabled={!!busy} className={`${btn} border-border-strong text-foreground`}>Release</button>
              )}
            </div>
          </section>
        )}

        {decided && (
          <section className="space-y-2 border-t border-border py-3" aria-label="Result">
            <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" /> Result</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setCorrecting(true)} disabled={!!busy} className={`${btn} border-primary/50 text-primary`}>
                <ShieldCheck className="h-4 w-4" /> Correct result
              </button>
              {canUndo && (
                <button type="button" onClick={undo} disabled={!!busy} className={`${btn} border-danger/50 text-danger`}>
                  {busy === "undo" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Undo result
                </button>
              )}
            </div>
          </section>
        )}

        <div className="border-t border-border pt-3">
          <Link href={matchPath(match.tournament_id, match.id)} className={`${btn} border-border-strong text-foreground`}>
            <ExternalLink className="h-4 w-4" /> Open match page
          </Link>
        </div>
      </div>

      {correcting && (
        <MatchCorrectionDialog
          open
          onOpenChange={(o) => { if (!o) setCorrecting(false); }}
          matchId={match.id}
          team1Label={t1}
          team2Label={t2}
          onApplied={() => { setCorrecting(false); done("Result corrected"); onClose(); }}
        />
      )}
    </div>
  );
}
