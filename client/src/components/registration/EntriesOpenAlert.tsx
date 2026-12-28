import { useMemo } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { BellRing, CalendarClock, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useRegistrationWindows } from "@/hooks/useRegistration";
import { useEntryAlert, useSetEntryAlert } from "@/hooks/queries/useEntryAlert";
import { summariseEntryWindows, waitingText } from "@/lib/registration/entryAlerts";
import { rememberReturnUrl } from "@/lib/returnUrl";
import { tournamentPath } from "@/lib/tournamentRoutes";
import { isRegistrationFlagOn } from "@/services/tournament/registrationEntries";
import type { RegistrationTournament } from "@/types/registration";
import { formatIST } from "./registrationText";

/**
 * "Tell me when entries open", under the tournament title while in-app
 * entries (flag on) haven't opened yet. Signed-in members switch an alert on
 * or off; signed-out visitors are offered a sign-in; organisers also see how
 * many people are waiting. The server sends the alerts (in-app + push): once
 * when entries open, once about a day before they close if still not entered.
 * Nothing shows for flag-off tournaments, or before the migration is applied.
 */
export function EntriesOpenAlert({ tournament }: { tournament: RegistrationTournament | null | undefined }) {
  const { session } = useAuth();
  const flagOn = !!tournament && isRegistrationFlagOn(tournament);
  const windows = useRegistrationWindows(flagOn ? tournament : null);
  const summary = useMemo(() => summariseEntryWindows(Object.values(windows)), [windows]);
  const notOpen = flagOn && summary.state === "not_open";
  const { data } = useEntryAlert(tournament?.id, notOpen);
  const toggle = useSetEntryAlert(tournament?.id ?? "");

  if (!tournament || !notOpen || !data?.available) return null;
  const opens = summary.opensAt ? formatIST(summary.opensAt) : null;
  const managerLine = data.canManage ? waitingText(data) : null;

  const change = (on: boolean) =>
    toggle.mutate(on, {
      onSuccess: () =>
        toast.success(on ? "We'll tell you when entries open" : "Alert turned off", {
          description: on ? "And once more a day before they close, if you haven't entered by then." : undefined,
        }),
      onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't change the alert"),
    });

  return (
    <div className="mt-3 flex flex-col items-center gap-1.5" data-testid="entries-open-alert">
      {opens && (
        <p className="inline-flex items-center gap-1.5 text-xs font-bold text-soft">
          <CalendarClock className="w-3.5 h-3.5 text-primary" aria-hidden /> Entries open {opens}
        </p>
      )}
      {!session ? (
        <Link
          href="/join"
          onClick={() => rememberReturnUrl(tournamentPath(tournament.id))}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-black text-primary hover:bg-primary/10"
        >
          <BellRing className="w-3.5 h-3.5" aria-hidden /> Sign in to get an alert
        </Link>
      ) : data.subscribed ? (
        <p className="inline-flex flex-wrap items-center justify-center gap-2 text-xs text-soft">
          <span className="inline-flex items-center gap-1.5 font-bold text-success">
            <BellRing className="w-3.5 h-3.5" aria-hidden /> We'll tell you when entries open
          </span>
          <button
            type="button"
            disabled={toggle.isPending}
            onClick={() => change(false)}
            className="min-h-[32px] font-bold text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
          >
            Turn off
          </button>
        </p>
      ) : (
        <button
          type="button"
          disabled={toggle.isPending}
          onClick={() => change(true)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 text-xs font-black text-primary hover:bg-primary/15 disabled:opacity-50"
        >
          {toggle.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <BellRing className="w-3.5 h-3.5" aria-hidden />}
          Tell me when entries open
        </button>
      )}
      {managerLine && <p className="text-[11px] text-muted-foreground">{managerLine}</p>}
    </div>
  );
}

/** Registration view (organisers): how many people asked to be told when entries open. */
export function EntryAlertWaitingNote({ tournamentId }: { tournamentId: string }) {
  const { data } = useEntryAlert(tournamentId);
  if (!data?.available || !data.canManage) return null;
  const line = waitingText(data);
  if (!line) return null;
  return (
    <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-soft" data-testid="entry-alert-waiting">
      <BellRing className="w-3.5 h-3.5 text-primary" aria-hidden /> {line}
    </p>
  );
}
