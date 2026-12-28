import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useMatchCheers, matchCheersKey } from "@/hooks/queries/useMatchCheers";
import {
  CHEER_CAP,
  CHEER_GAP_MS,
  CHEER_KINDS,
  addCheer,
  cheerTotal,
  cheersLabel,
  maxCounts,
  refusalMessage,
  shortCount,
  sideTotal,
  type CheerKind,
  type CheerSide,
} from "@/lib/cheers";
import type { MatchView } from "@/lib/matchView";
import { rememberReturnUrl } from "@/lib/returnUrl";
import { sendCheer, type MatchCheersResult } from "@/services/tournament/cheers";
import { CheerCounts } from "@/components/cheers/CheerCounts";
import { cn } from "@/lib/utils";

/**
 * Live cheers on the match page. While the match is live, signed-in members
 * tap 👏 or 🔥 for either side; everyone (signed out too) sees the counts
 * update in real time. After the match the final counts stay as a quiet line.
 * Hidden when the tournament has cheers off, for byes and undecided sides,
 * and until the cheers migration is applied.
 */
export function MatchCheersCard({
  view,
  tournament,
}: {
  view: MatchView;
  tournament: { id: string; cheers_enabled?: boolean | null };
}) {
  const live = view.state === "live";
  const off = tournament.cheers_enabled === false;
  const playable = !view.sides.some((s) => s.isBye || s.isTbd);
  const { available, counts, loaded } = useMatchCheers(off || !playable ? null : view.id, live);
  const { session } = useAuth();
  const qc = useQueryClient();

  // Buttons rest for the server's gap after each tap.
  const [resting, setResting] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current != null) window.clearTimeout(timer.current);
  }, []);

  if (off || !playable || !available || !loaded) return null;
  const total = cheerTotal(counts);
  if (!live && total === 0) return null;

  const rest = (ms: number) => {
    setResting(true);
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setResting(false), ms);
  };

  const capped = remaining === 0;

  const cheer = async (side: CheerSide, kind: CheerKind) => {
    if (pending || resting || capped) return;
    const key = matchCheersKey(view.id);
    const before = qc.getQueryData<MatchCheersResult>(key);
    qc.setQueryData<MatchCheersResult>(key, { available: true, counts: addCheer(before?.counts ?? counts, side, kind) });
    setPending(true);
    rest(CHEER_GAP_MS);
    try {
      const answer = await sendCheer(view.id, side, kind);
      // Accepted: our cheer is real, so a Realtime row that landed meanwhile
      // (higher) must not be undone. Refused: the server's counts drop the
      // optimistic +1.
      const latest = qc.getQueryData<MatchCheersResult>(key)?.counts;
      const counts = answer.accepted && latest ? maxCounts(latest, answer.counts) : answer.counts;
      qc.setQueryData<MatchCheersResult>(key, { available: true, counts });
      if (answer.accepted) setRemaining(answer.remaining);
      else {
        if (answer.reason === "cap") setRemaining(0);
        if (answer.reason === "too_fast" && answer.retryInMs > 0) rest(answer.retryInMs);
        if (answer.reason === "not_live" || answer.reason === "off") void qc.invalidateQueries({ queryKey: ["tournament-route", tournament.id] });
        const msg = refusalMessage(answer.reason);
        if (msg) toast(msg);
      }
    } catch (e) {
      if (before) qc.setQueryData<MatchCheersResult>(key, before);
      else void qc.invalidateQueries({ queryKey: key });
      toast.error(e instanceof Error && /sign in/i.test(e.message) ? "Sign in to cheer" : "Couldn't send your cheer. Try again.");
    } finally {
      setPending(false);
    }
  };

  if (!live) {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground" data-testid="match-cheers-final">
        <span className="font-bold">Cheers</span>
        {([1, 2] as const).map((side) => (
          <span key={side} className="inline-flex min-w-0 items-center gap-1.5">
            <span className="max-w-[10rem] truncate">{view.sides[side - 1].label}</span>
            <CheerCounts counts={side === 1 ? counts.side1 : counts.side2} />
            {sideTotal(side === 1 ? counts.side1 : counts.side2) === 0 && <span>none</span>}
          </span>
        ))}
      </p>
    );
  }

  return (
    <section
      aria-labelledby="match-cheers-heading"
      className="bg-card rounded-3xl border border-border shadow-sm px-4 py-3 sm:px-5"
      data-testid="match-cheers"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="match-cheers-heading" className="text-sm font-black text-foreground">
          Cheer them on
        </h2>
        {session && remaining != null && remaining <= 5 && (
          <span className="text-[11px] font-bold text-muted-foreground" role="status">
            {remaining === 0 ? "No cheers left" : `${remaining} cheer${remaining === 1 ? "" : "s"} left`}
          </span>
        )}
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-2">
        {([1, 2] as const).map((side) => {
          const c = side === 1 ? counts.side1 : counts.side2;
          const label = view.sides[side - 1].label;
          return (
            <li key={side} className="min-w-0 rounded-2xl bg-muted px-3 py-2">
              <p className="truncate text-xs font-bold text-soft">{label}</p>
              <p className="sr-only" aria-live="polite">
                {label}: {cheersLabel(c)}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CHEER_KINDS.map(({ kind, emoji, label: kindLabel }) =>
                  session ? (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => void cheer(side, kind)}
                      disabled={pending || resting || capped}
                      aria-label={`${kindLabel} for ${label} (${c[kind]} so far)`}
                      className={cn(
                        "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-border bg-card px-2.5 text-sm font-black tabular-nums text-foreground transition",
                        "hover:border-primary active:scale-95 disabled:opacity-60",
                      )}
                    >
                      <span aria-hidden>{emoji}</span>
                      <span aria-hidden>{shortCount(c[kind])}</span>
                    </button>
                  ) : (
                    <span
                      key={kind}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-xl px-1.5 text-sm font-black tabular-nums text-foreground"
                      aria-hidden
                    >
                      {emoji} {shortCount(c[kind])}
                    </span>
                  ),
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!session ? (
        <Link
          href="/join"
          onClick={() => rememberReturnUrl()}
          className="mt-2 inline-flex min-h-[44px] items-center text-xs font-black text-primary hover:underline underline-offset-2"
        >
          Sign in to cheer
        </Link>
      ) : (
        <p className="mt-2 text-[11px] text-muted-foreground">
          One cheer every few seconds, up to {CHEER_CAP} a match.
        </p>
      )}
    </section>
  );
}
