/**
 * Notices a newer website deploy while a tab stays open.
 *
 * Every build writes build-id.json next to index.html and bakes the same id
 * into the bundle (vite.config.ts). An open tab re-reads the file when it
 * comes back into view (at most every CHECK_EVERY_MS); when the ids differ, the
 * next screen change loads the new build instead of the old code. The Android
 * app ships its own files and uses the Play update prompt instead.
 */

export const CHECK_EVERY_MS = 10 * 60_000;

export const CURRENT_BUILD_ID: string = import.meta.env.VITE_BUILD_ID ?? "";

/** True when the deployed build differs from the running one (unknowns never count). */
export function isNewerBuild(current: string, deployed: string | null | undefined): boolean {
  return !!current && !!deployed && deployed !== current;
}

export async function fetchDeployedBuildId(base: string = import.meta.env.BASE_URL): Promise<string | null> {
  try {
    const res = await fetch(`${base}build-id.json`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { buildId?: unknown };
    return typeof body.buildId === "string" ? body.buildId : null;
  } catch {
    return null;
  }
}
