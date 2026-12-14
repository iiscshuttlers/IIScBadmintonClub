import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ExternalLink, Loader2, ToggleRight } from "lucide-react";
import { toast } from "sonner";
import { adminService } from "@/services/adminService";
import { useAuth } from "@/contexts/AuthContext";
import { useAdminHistory } from "@/contexts/AdminHistoryContext";
import { FeaturesPanel } from "./FeaturesPanel";
import { FEATURE_FLAGS, readFlagValues, type FeatureFlagDef, type FlagValues } from "./featureFlags";

/**
 * System → Feature flags: every club-wide on/off switch for a feature (see
 * featureFlags.ts), plus the read-only feature catalog. Each flip is saved at
 * once, merged into the stored club_settings row so Settings' and Content's
 * keys stay untouched, and recorded in History so it can be undone.
 */
export function FeatureFlagsPanel() {
  const { session } = useAuth();
  const { recordAction } = useAdminHistory();
  const [, setLocation] = useLocation();
  const [values, setValues] = useState<FlagValues | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setValues(readFlagValues(await adminService.getClubSettings()));
    } catch {
      setLoadFailed(true);
      setValues(readFlagValues(null));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const flip = async (flag: FeatureFlagDef) => {
    if (!values || busy) return;
    const turnOn = !values[flag.key];
    setBusy(flag.key);
    try {
      // Merge into what is stored now, so a stale copy can't revert other keys.
      const before = (await adminService.getClubSettings()) ?? {};
      const after = { ...before, [flag.key]: turnOn };
      await adminService.saveClubSettings(after, session?.user?.email || "admin");
      await recordAction({
        action_type: "update",
        entity_type: "site_data",
        entity_id: "club_settings",
        before_state: before,
        after_state: after,
        label: `Turned ${flag.label.toLowerCase()} ${turnOn ? "on" : "off"}`,
      });
      setValues((v) => (v ? { ...v, [flag.key]: turnOn } : v));
      toast.success(`${flag.label} is ${turnOn ? "on" : "off"}`);
    } catch (err: any) {
      toast.error(err?.message || `Couldn't change ${flag.label.toLowerCase()}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-8">
      <section aria-labelledby="feature-switches-heading" className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-1 flex items-center gap-2">
          <ToggleRight className="h-5 w-5 text-primary" aria-hidden />
          <h2 id="feature-switches-heading" className="font-black text-foreground">Feature switches</h2>
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          Changes apply straight away and can be undone from History.
        </p>
        {loadFailed && (
          <p role="alert" className="mb-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
            Couldn't read the saved switches, so these show the defaults.{" "}
            <button type="button" onClick={() => void load()} className="font-bold underline">Try again</button>
          </p>
        )}
        {!values ? (
          <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading" /></div>
        ) : (
          <ul className="flex flex-col gap-3">
            {FEATURE_FLAGS.map((flag) => {
              const on = values[flag.key];
              const id = `flag-${flag.key}`;
              return (
                <li key={flag.key} className="flex flex-col gap-3 rounded-xl border border-border bg-muted/50 p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p id={id} className="flex flex-wrap items-center gap-2 text-sm font-bold text-foreground">
                      {flag.label}
                      {!flag.connected && (
                        <span className="rounded-md border border-border-strong bg-muted px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                          Not in use yet
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {flag.description}
                      {!flag.connected && " Saved, but nothing in the app reads this switch at the moment."}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    {flag.viewHref && (
                      <button
                        type="button"
                        onClick={() => setLocation(flag.viewHref!)}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-xl px-3 text-xs font-bold text-info hover:bg-muted"
                        aria-label={`View the ${flag.label.toLowerCase()}`}
                      >
                        View <ExternalLink className="h-3 w-3" aria-hidden />
                      </button>
                    )}
                    <span className="w-7 text-right text-xs font-bold text-muted-foreground" aria-hidden>{on ? "On" : "Off"}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-labelledby={id}
                      disabled={busy !== null}
                      onClick={() => void flip(flag)}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span className={`relative h-6 w-12 rounded-full transition-colors ${on ? "bg-success" : "bg-muted-strong"}`}>
                        {busy === flag.key ? (
                          <Loader2 className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 animate-spin text-foreground" aria-hidden />
                        ) : (
                          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-background shadow transition-all ${on ? "left-6" : "left-0.5"}`} />
                        )}
                      </span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="feature-catalog-heading" className="space-y-3">
        <div>
          <h2 id="feature-catalog-heading" className="font-black text-foreground">Feature catalog</h2>
          <p className="text-xs text-muted-foreground">Every feature in the app and its status. Read-only.</p>
        </div>
        <FeaturesPanel />
      </section>
    </div>
  );
}
