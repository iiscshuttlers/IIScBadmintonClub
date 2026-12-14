import { Lock, Hand, ShieldCheck, X } from "lucide-react";

/**
 * Someone else holds this match's single-scorer lock. Taps here are not
 * saved; the umpire can ask for the match, take it over (referee, organiser
 * or admin: the server decides) or leave. The score follows the real scorer.
 */
export function ScorerLockBanner({
  name,
  handoverRequested,
  onRequest,
  onTakeOver,
  onLeave,
  compact = false,
}: {
  name: string;
  handoverRequested?: boolean;
  onRequest?: () => void;
  onTakeOver?: () => void;
  onLeave?: () => void;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      className={`rounded-2xl border border-warning/40 bg-warning/10 ${compact ? "mx-3 my-2 p-2.5" : "mb-3 p-3"} text-left`}
    >
      <div className="flex items-start gap-2.5">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-warning">{name} is scoring this match</p>
          {!compact && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              You're watching their score. Taps here aren't saved until the match is handed to you.
            </p>
          )}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {onRequest && (
          <button
            type="button"
            onClick={onRequest}
            disabled={handoverRequested}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-black text-primary-foreground disabled:opacity-60"
          >
            <Hand className="h-4 w-4" aria-hidden />
            {handoverRequested ? "Asked: waiting for them" : "Ask to take over"}
          </button>
        )}
        {onTakeOver && (
          <button
            type="button"
            onClick={onTakeOver}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-strong bg-card px-3 text-xs font-black text-foreground"
            title="Referees, organisers and admins can take over without the scorer's OK"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden />
            Take over now
          </button>
        )}
        {onLeave && (
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden />
            Leave
          </button>
        )}
      </div>
    </div>
  );
}
