import { useEffect } from "react";

type WakeLockSentinelLike = { release: () => Promise<void>; released?: boolean };
type WakeLockApi = { request: (type: "screen") => Promise<WakeLockSentinelLike> };

/**
 * Keep the screen on while `active` (a match in play), so the umpire's phone
 * doesn't lock between rallies. Uses the Screen Wake Lock API where the
 * browser or WebView has it; the lock is dropped by the system whenever the
 * page is hidden, so it is taken again when the page comes back.
 */
export function useScreenWakeLock(active: boolean) {
  useEffect(() => {
    const api = (typeof navigator !== "undefined" ? (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock : undefined);
    if (!active || !api) return;

    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      try {
        const next = await api.request("screen");
        if (cancelled) {
          void next.release().catch(() => {});
          return;
        }
        sentinel = next;
      } catch {
        // Not allowed (battery saver, no user gesture yet): carry on without it.
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void acquire();
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
      sentinel = null;
    };
  }, [active]);
}
