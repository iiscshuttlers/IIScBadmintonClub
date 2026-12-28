import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { reportInstallIfDue } from "@/services/appInstalls";

/** Let the app settle first: recording never competes with the first screen. */
const START_DELAY_MS = 4000;

/**
 * Records which version this install runs (services/appInstalls): on start,
 * after sign-in or sign-out, and when the app comes back to the foreground.
 * At most once a day per install unless something changed. Renders nothing,
 * never prompts, never blocks.
 */
export function InstallRecorder() {
  const { session, profile, isInitializing } = useAuth();
  const signedIn = !!session;
  const playerId = profile?.id ?? null;

  useEffect(() => {
    // Local dev servers would add made-up installs.
    if (isInitializing || import.meta.env.DEV) return;
    const report = () => void reportInstallIfDue({ signedIn, playerId });
    const timer = window.setTimeout(report, START_DELAY_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") report();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isInitializing, signedIn, playerId]);

  return null;
}
