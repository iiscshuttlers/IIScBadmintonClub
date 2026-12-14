import { useEffect, useState } from "react";
import { BellRing, X } from "lucide-react";
import { toast } from "sonner";
import { getAlertsState, turnOnAlerts, type AlertsState } from "@/lib/pushAlerts";
import { track } from "@/lib/analytics";

const DISMISS_KEY = "alerts-nudge-dismissed:";

function wasDismissed(context: string): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY + context) === "1";
  } catch {
    return false;
  }
}

/**
 * A one-line "Turn on alerts" card for signed-in people on a device that has
 * never said yes or no to push. Hidden once alerts are on, when they're
 * blocked in settings (no nagging), or after "Not now" for this context.
 */
export function AlertsNudge({ context, text, signedIn }: { context: "entry" | "checkin" | "my_matches"; text: string; signedIn: boolean }) {
  const [state, setState] = useState<AlertsState | null>(null);
  const [dismissed, setDismissed] = useState(() => wasDismissed(context));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    getAlertsState().then((s) => { if (!cancelled) setState(s); });
    return () => { cancelled = true; };
  }, [signedIn]);

  if (!signedIn || dismissed || state !== "prompt") return null;

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY + context, "1"); } catch { /* private mode */ }
    setDismissed(true);
  };

  const turnOn = async () => {
    setBusy(true);
    const next = await turnOnAlerts();
    setBusy(false);
    setState(next);
    track("alerts_nudge", { context, result: next });
    if (next === "granted") toast.success("Alerts are on for this device");
    else if (next === "denied") toast("Alerts are blocked", { description: "Allow notifications for this app in your phone or browser settings." });
  };

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-3" data-testid={`alerts-nudge-${context}`}>
      <BellRing className="h-5 w-5 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1 text-sm text-soft">{text}</p>
      <button
        type="button"
        onClick={turnOn}
        disabled={busy}
        className="shrink-0 min-h-[40px] rounded-xl bg-primary px-3 text-xs font-black text-primary-foreground disabled:opacity-60"
      >
        Turn on alerts
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Not now"
        title="Not now"
        className="shrink-0 -mr-1 inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-soft"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

/**
 * After a follow: if this device has never been asked, offer alerts right in
 * the confirmation toast (its button is the tap the browser needs).
 */
export async function offerAlertsAfterFollow(message: string): Promise<void> {
  const state = await getAlertsState();
  if (state !== "prompt") {
    toast.success(message);
    return;
  }
  toast.success(message, {
    description: "Turn on alerts so they reach this device.",
    action: {
      label: "Turn on",
      onClick: () => {
        void turnOnAlerts().then((next) => {
          track("alerts_nudge", { context: "follow", result: next });
          if (next === "granted") toast.success("Alerts are on for this device");
        });
      },
    },
  });
}
