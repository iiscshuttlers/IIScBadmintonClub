/**
 * Recovery from "stale deploy" errors on the website.
 *
 * Each deploy renames the lazy-loaded chunks, so a tab opened before a deploy
 * asks for files that no longer exist. Browsers word the failure differently
 * (Chrome, Safari, Firefox, and Vite's own CSS preload check); every one of
 * them means "reload to get the new build". We reload once, and only reload
 * again after RELOAD_WINDOW_MS, so a chunk that is really missing can't loop.
 * The Android app ships its files inside the APK and never hits this.
 */

const RELOAD_KEY = "chunk_reload_at";
const RELOAD_WINDOW_MS = 30_000;

const CHUNK_ERROR_PATTERNS = [
  "Failed to fetch dynamically imported module", // Chrome, Edge
  "Importing a module script failed", // Safari
  "error loading dynamically imported module", // Firefox
  "Unable to preload CSS", // Vite CSS preload
  "Loading chunk", // webpack-style wording some libraries rethrow
  "Loading CSS chunk",
];

export function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: unknown; message?: unknown };
  if (e.name === "ChunkLoadError") return true;
  const message = typeof e.message === "string" ? e.message : "";
  return CHUNK_ERROR_PATTERNS.some((p) => message.includes(p));
}

type Store = Pick<Storage, "getItem" | "setItem">;

function safeStore(): Store | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * True when a reload for a new build may happen now (none in the last
 * RELOAD_WINDOW_MS). Records the attempt when it returns true.
 */
export function claimReload(now = Date.now(), store: Store | null = safeStore()): boolean {
  if (!store) return true;
  const last = Number(store.getItem(RELOAD_KEY));
  if (Number.isFinite(last) && last > 0 && now - last < RELOAD_WINDOW_MS) return false;
  store.setItem(RELOAD_KEY, String(now));
  return true;
}

/** Reloads the page for a new build. False when a reload just happened (show an error instead). */
export function reloadForNewBuild(): boolean {
  if (!claimReload()) return false;
  window.location.reload();
  return true;
}

/**
 * Vite fires `vite:preloadError` when a lazy chunk (JS or CSS) fails to load.
 * Reload once; if we just reloaded, let the error reach the error screen.
 * Also drops the `nocache` parameter older builds added to the address.
 */
export function installChunkRecovery(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadForNewBuild()) event.preventDefault();
  });

  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("nocache")) {
      url.searchParams.delete("nocache");
      window.history.replaceState(window.history.state, "", url.toString());
    }
  } catch {
    // Never block startup on address cleanup.
  }
}
