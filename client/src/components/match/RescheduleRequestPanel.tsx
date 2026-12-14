import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Check, Clock, Loader2, UserX, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useMatchReschedule, useRefreshMatchRequests } from "@/hooks/queries/useMatchRequests";
import { useOpenMatchViews } from "@/hooks/queries/useMatchViews";
import {
  OPEN_RESCHEDULE,
  cancelReschedule,
  decideReschedule,
  requestReschedule,
  respondReschedule,
  type RescheduleRequest,
} from "@/services/tournament/matchRequests";
import { courtLabel, type MatchView } from "@/lib/matchView";
import { DEFAULT_IMPACT_RULES, rescheduleImpact } from "@/lib/rescheduleImpact";
import { formatDateTime, fromDateTimeInputValue, toDateTimeInputValue } from "@/lib/dates";

/** How long a closed request's outcome stays on the match page. */
const OUTCOME_DAYS = 3;
const REASON_MAX = 300;

export interface RescheduleTournament {
  id: string;
  min_rest_minutes?: number | null;
  estimated_match_minutes?: number | null;
}

const when = (at: string | null | undefined) => (at ? formatDateTime(at, { weekday: "short", year: "never" }) : "no time");

function statusChip(r: RescheduleRequest): string {
  return r.status === "awaiting_players" ? "Waiting for players" : "Waiting for organisers";
}

function outcomeText(r: RescheduleRequest): string | null {
  const note = r.decision_note ? ` Note: ${r.decision_note}` : "";
  switch (r.status) {
    case "approved":
      return `Moved to ${when(r.proposed_at)}, approved by the organisers.${note}`;
    case "rejected":
      return `The organisers kept the original time.${note}`;
    case "declined": {
      const who = r.responses.find((x) => x.approved === false);
      return `${who?.name ?? "A player"} couldn't make ${when(r.proposed_at)}, so the match stays as scheduled.`;
    }
    case "cancelled":
      return `${r.requester_name ?? "The player"} withdrew the request to move this match.`;
    case "expired":
      return "The reschedule request closed because the match was moved or started.";
    default:
      return null;
  }
}

/**
 * Reschedule requests on the match page. Players on a scheduled match can
 * ask to move it; their partner and opponents agree or decline here; then
 * the tournament's organisers and referees approve or reject, seeing what
 * else the move would touch. Everyone else sees nothing.
 */
export function RescheduleRequestPanel({
  view,
  tournament,
  myPlayerId,
}: {
  view: MatchView;
  tournament: RescheduleTournament;
  myPlayerId: string | null | undefined;
}) {
  const isMine = !!myPlayerId && view.sides.some((s) => s.playerIds.includes(myPlayerId));
  const q = useMatchReschedule(view.id);
  const refresh = useRefreshMatchRequests();
  const [asking, setAsking] = useState(false);

  const data = q.data;
  const open = data?.requests.find((r) => OPEN_RESCHEDULE.has(r.status)) ?? null;
  const canDecide = !!data?.canDecide;
  // Officials need every open match of the tournament to judge the impact.
  const openViews = useOpenMatchViews(canDecide && open ? tournament.id : "");

  if (!data?.available) return null;
  const latest = data.requests[0] ?? null;
  const recent =
    !open && latest && Date.now() - Date.parse(latest.decided_at ?? latest.created_at) < OUTCOME_DAYS * 86_400_000
      ? latest
      : null;
  const canAsk = isMine && view.state === "scheduled" && !!view.scheduledAt && !open;
  if (!open && !canAsk && !recent) return null;

  return (
    <section aria-labelledby={`reschedule-${view.id}`} className="bg-card rounded-3xl border border-border shadow-sm p-5 sm:p-6 space-y-3">
      <h2 id={`reschedule-${view.id}`} className="flex items-center gap-2 text-sm font-black text-foreground">
        <CalendarClock className="w-4 h-4 text-primary" aria-hidden /> Reschedule
      </h2>

      {open ? (
        <OpenRequest
          request={open}
          view={view}
          myPlayerId={myPlayerId ?? null}
          canDecide={canDecide}
          openViews={openViews.views}
          rules={{
            minRestMinutes: tournament.min_rest_minutes ?? DEFAULT_IMPACT_RULES.minRestMinutes,
            matchMinutes: tournament.estimated_match_minutes ?? DEFAULT_IMPACT_RULES.matchMinutes,
          }}
          onChanged={(moved) => refresh(moved)}
        />
      ) : (
        recent && <p className="text-sm text-soft">{outcomeText(recent)}</p>
      )}

      {canAsk && (
        <>
          <p className="text-sm text-muted-foreground">
            Can't make {when(view.scheduledAt)}? Ask your partner and opponents first; then the organisers decide.
          </p>
          <button
            type="button"
            onClick={() => setAsking(true)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-black"
          >
            <CalendarClock className="w-4 h-4" aria-hidden /> Ask to reschedule
          </button>
          <AskDialog
            open={asking}
            view={view}
            myPlayerId={myPlayerId!}
            onClose={() => setAsking(false)}
            onSent={() => {
              setAsking(false);
              refresh();
            }}
          />
        </>
      )}
    </section>
  );
}

function OpenRequest({
  request: r,
  view,
  myPlayerId,
  canDecide,
  openViews,
  rules,
  onChanged,
}: {
  request: RescheduleRequest;
  view: MatchView;
  myPlayerId: string | null;
  canDecide: boolean;
  openViews: MatchView[];
  rules: { minRestMinutes: number; matchMinutes: number };
  onChanged: (moved?: boolean) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [court, setCourt] = useState(view.court ?? "");
  const mine = myPlayerId ? r.responses.find((x) => x.player_id === myPlayerId) : undefined;
  const iAsked = !!myPlayerId && r.requested_by === myPlayerId;
  const impact = useMemo(
    () => (canDecide ? rescheduleImpact(view, r.proposed_at, court || null, openViews, rules) : []),
    [canDecide, view, r.proposed_at, court, openViews, rules],
  );

  const run = async (key: string, fn: () => Promise<unknown>, ok: string, moved = false) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      setDeclining(false);
      setNote("");
      onChanged(moved);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-foreground">
          <span className="font-black">{r.requester_name ?? "A player"}</span> asks to move this match from{" "}
          <span className="font-bold">{when(r.original_at)}</span> to <span className="font-black text-primary">{when(r.proposed_at)}</span>.
        </p>
        <span className="rounded-full bg-warning/15 px-2.5 py-1 text-[11px] font-black text-warning">{statusChip(r)}</span>
      </div>
      <p className="text-sm text-soft">
        <span className="font-bold text-foreground">Reason:</span> {r.reason}
      </p>

      <ol className="space-y-1 text-sm" aria-label="Who has agreed">
        {r.responses.map((x) => (
          <li key={x.player_id} className="flex items-center gap-2">
            {x.approved === true ? (
              <Check className="w-4 h-4 text-success shrink-0" aria-hidden />
            ) : x.approved === false ? (
              <X className="w-4 h-4 text-danger shrink-0" aria-hidden />
            ) : (
              <Clock className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />
            )}
            <span className="font-semibold">{x.name ?? "Player"}</span>
            <span className="text-muted-foreground">
              {x.approved === true ? "agreed" : x.approved === false ? "can't make it" : "hasn't answered"}
            </span>
          </li>
        ))}
        {r.not_asked.map((label) => (
          <li key={label} className="flex items-center gap-2">
            <UserX className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />
            <span className="font-semibold">{label}</span>
            <span className="text-muted-foreground">no app account, so not asked; the organisers will check</span>
          </li>
        ))}
        <li className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />
          <span className="font-semibold">Organisers and referees</span>
          <span className="text-muted-foreground">{r.status === "awaiting_officials" ? "deciding now" : "decide after the players agree"}</span>
        </li>
      </ol>

      {/* Partner / opponent: agree or decline. */}
      {mine && mine.approved === null && r.status === "awaiting_players" && (
        <div className="space-y-2 rounded-2xl border border-border bg-muted/40 p-3">
          <p className="text-sm font-bold text-foreground">Can you play at {when(r.proposed_at)}?</p>
          {declining && (
            <label className="block text-xs font-bold text-soft">
              Note for the others (optional)
              <textarea
                value={note}
                maxLength={REASON_MAX}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className="mt-1 w-full rounded-xl border border-border bg-background p-2 text-sm text-foreground"
              />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {!declining ? (
              <>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => run("agree", () => respondReschedule(r.id, myPlayerId!, true), "Thanks, you agreed.")}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-black disabled:opacity-60"
                >
                  {busy === "agree" ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Check className="w-4 h-4" aria-hidden />} Yes, I can
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => setDeclining(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-border text-sm font-black text-foreground"
                >
                  No, I can't
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => run("decline", () => respondReschedule(r.id, myPlayerId!, false, note), "You declined. The match stays as scheduled.")}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-danger text-danger-foreground text-sm font-black disabled:opacity-60"
                >
                  {busy === "decline" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Decline the new time
                </button>
                <button
                  type="button"
                  onClick={() => setDeclining(false)}
                  className="min-h-[44px] px-3 text-sm font-bold text-muted-foreground"
                >
                  Back
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* The player who asked can withdraw. */}
      {iAsked && (
        <button
          type="button"
          disabled={!!busy}
          onClick={() => run("cancel", () => cancelReschedule(r.id), "Request withdrawn.")}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-border text-sm font-black text-foreground disabled:opacity-60"
        >
          {busy === "cancel" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Withdraw request
        </button>
      )}

      {/* Organisers and referees decide. */}
      {canDecide && (
        <div className="space-y-3 rounded-2xl border border-border bg-muted/40 p-3">
          <p className="text-sm font-black text-foreground">For organisers and referees</p>
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1">What else this touches</p>
            {impact.length === 0 ? (
              <p className="text-sm text-success">No other match clashes with {when(r.proposed_at)}.</p>
            ) : (
              <ul className="space-y-2">
                {impact.map((item) => (
                  <li key={item.matchId} className="rounded-xl border border-warning/40 bg-warning/10 p-2 text-sm">
                    <p className="font-bold text-foreground">{item.label}</p>
                    {item.reasons.map((reason) => (
                      <p key={reason} className="text-soft">
                        {reason}
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Based on {rules.matchMinutes}-minute matches and {rules.minRestMinutes} minutes' rest.
            </p>
          </div>
          <label className="block text-xs font-bold text-soft">
            Court for the new time
            <input
              value={court}
              onChange={(e) => setCourt(e.target.value)}
              placeholder="Keep the current court"
              className="mt-1 w-full min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            />
          </label>
          <label className="block text-xs font-bold text-soft">
            Note to the players (optional)
            <textarea
              value={note}
              maxLength={REASON_MAX}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-xl border border-border bg-background p-2 text-sm text-foreground"
            />
          </label>
          {r.status !== "awaiting_officials" && (
            <p className="text-xs text-muted-foreground">You can approve once every asked player has agreed.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!busy || r.status !== "awaiting_officials"}
              onClick={() =>
                run(
                  "approve",
                  () => decideReschedule(r.id, true, note, court && court !== view.court ? court : undefined),
                  `Moved to ${when(r.proposed_at)}${court ? ` on ${courtLabel(court)}` : ""}.`,
                  true,
                )
              }
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-black disabled:opacity-60"
            >
              {busy === "approve" ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Check className="w-4 h-4" aria-hidden />} Approve the move
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => run("reject", () => decideReschedule(r.id, false, note), "Kept the current time. The players were told.")}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-border text-sm font-black text-foreground disabled:opacity-60"
            >
              {busy === "reject" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Keep the current time
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AskDialog({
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
  const [at, setAt] = useState(() => toDateTimeInputValue(view.scheduledAt));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const mySide = view.sides.findIndex((s) => s.playerIds.includes(myPlayerId));
  const others = view.sides.flatMap((s, i) => (i === mySide ? s.playerIds.filter((id) => id !== myPlayerId) : s.playerIds));
  const unlinked = view.sides.filter((s) => s.playerIds.length === 0 && !s.isTbd && !s.isBye).map((s) => s.label);

  const iso = fromDateTimeInputValue(at);
  const tooSoon = !!iso && Date.parse(iso) < Date.now() + 10 * 60_000;
  const same = !!iso && !!view.scheduledAt && Date.parse(iso) === Date.parse(view.scheduledAt);
  const reasonOk = reason.trim().length >= 3;
  const problem = !iso ? "Pick a new date and time." : tooSoon ? "Pick a time at least 10 minutes from now." : same ? "That's the current time." : null;

  const send = async () => {
    if (!iso || problem || !reasonOk) return;
    setBusy(true);
    try {
      const res = await requestReschedule(view.id, myPlayerId, iso, reason.trim());
      toast.success(res.status === "awaiting_officials" ? "Sent to the organisers." : "Sent. Your partner and opponents will be asked.");
      setReason("");
      onSent();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send the request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ask to reschedule</DialogTitle>
          <DialogDescription>
            Now {when(view.scheduledAt)}
            {view.court ? ` on ${courtLabel(view.court)}` : ""}. {others.length > 0
              ? `Your ${others.length === 1 ? "opponent" : "partner and opponents"} agree first, then the organisers decide.`
              : "The organisers decide."}{" "}
            Everyone gets a notification at each step.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm font-bold text-foreground">
            New date and time (IST)
            <input
              type="datetime-local"
              value={at}
              onChange={(e) => setAt(e.target.value)}
              className="mt-1 w-full min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            />
          </label>
          {problem && at && <p className="text-xs font-bold text-warning">{problem}</p>}
          <label className="block text-sm font-bold text-foreground">
            Why? (everyone on the match sees this)
            <textarea
              value={reason}
              maxLength={REASON_MAX}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="e.g. Lab exam until 1 PM"
              className="mt-1 w-full rounded-xl border border-border bg-background p-2 text-sm text-foreground"
            />
          </label>
          {unlinked.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {unlinked.join(" and ")} {unlinked.length === 1 ? "has" : "have"} no app account, so the organisers will check with them.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="min-h-[44px] px-4 text-sm font-bold text-muted-foreground">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !!problem || !reasonOk}
              onClick={send}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-black disabled:opacity-60"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Send request
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
