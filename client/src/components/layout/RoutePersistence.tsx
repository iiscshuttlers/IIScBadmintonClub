import { useEffect, useRef } from "react";
import { useLocation, useSearch } from "wouter";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { rememberTournamentReturnRoute, routeKey } from "@/lib/routeContinuity";
import { parseSavedRoute, routeToRestore, serialiseRoute } from "@/lib/routeRestore";

const ROUTE_KEY = "iiscshuttlers:last_route";

/** The Android app, or the website installed as an app (both relaunch at "/"). */
function launchedAsApp(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  try {
    return ["standalone", "fullscreen", "minimal-ui"].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);
  } catch {
    return false;
  }
}

/**
 * Persists the current route and, in the app, reopens it on a cold start.
 *
 * The Android app and an installed web app relaunch at "/", losing the
 * user's place, so they reopen the last screen if it was left in the last
 * few hours (lib/routeRestore). A browser tab that opens "/" asked for Home
 * and stays there; explicit URLs (shared links, deep links, refresh) are
 * always respected.
 */
export function RoutePersistence() {
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const restored = useRef(false);

  // Restore once, on cold start only.
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hostname.endsWith("github.io")) {
      const base = "/IIScBadmintonClub";
      if (!window.location.pathname.startsWith(base)) {
        const target = base + window.location.pathname + window.location.search + window.location.hash;
        window.history.replaceState(null, "", target);
      }
    }

    if (restored.current) return;
    restored.current = true;

    // Only restore when we landed on the default entry point.
    if (location !== "/") return;

    try {
      const target = routeToRestore(parseSavedRoute(localStorage.getItem(ROUTE_KEY)), {
        launchedAsApp: launchedAsApp(),
        now: Date.now(),
      });
      // replace so the "/" cold-start entry doesn't sit in history
      if (target) setLocation(target, { replace: true });
    } catch {
      // localStorage unavailable (private mode, etc.) — nothing to restore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist on every route change (including query string + hash).
  useEffect(() => {
    const saveState = () => {
      try {
        const full = routeKey(location, window.location.search, window.location.hash);
        localStorage.setItem(ROUTE_KEY, serialiseRoute(full, Date.now()));
        rememberTournamentReturnRoute(full);
      } catch {
        // ignore write failures
      }
    };

    saveState();

    let sub: any;
    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) saveState();
    }).then(res => sub = res);

    return () => {
      if (sub) sub.remove();
    };
  }, [location, search]);

  return null;
}
