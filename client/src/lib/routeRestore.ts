/**
 * Which saved screen to reopen when the app starts at "/".
 *
 * The Android app and an installed web app always relaunch at "/", so they
 * reopen the last screen if it was left recently. A normal browser tab that
 * opens "/" was asked for Home (typed address, bookmark, link): it stays there.
 */

export const RESTORE_WITHIN_MS = 12 * 60 * 60_000;

const NO_RESTORE = new Set(["/", "/join", "/404"]);

export interface SavedRoute {
  route: string;
  at: number;
}

export function serialiseRoute(route: string, at: number): string {
  return JSON.stringify({ route, at } satisfies SavedRoute);
}

/** Old builds stored the bare route string; it has no time, so it never counts as recent. */
export function parseSavedRoute(raw: string | null): SavedRoute | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<SavedRoute>;
    if (typeof value?.route === "string" && typeof value.at === "number") return { route: value.route, at: value.at };
  } catch {
    // fall through: legacy plain string
  }
  return raw.startsWith("/") ? { route: raw, at: 0 } : null;
}

export function routeToRestore(
  saved: SavedRoute | null,
  opts: { launchedAsApp: boolean; now: number },
): string | null {
  if (!saved || !opts.launchedAsApp) return null;
  if (NO_RESTORE.has(saved.route.split("?")[0].split("#")[0])) return null;
  if (opts.now - saved.at > RESTORE_WITHIN_MS) return null;
  return saved.route;
}
