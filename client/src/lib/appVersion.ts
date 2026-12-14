/**
 * The newest app release, from two sources that drift apart: the
 * `app_version` site_data record (an admin's forced update) and the live
 * website's data/app-version.json (written by every release). The record
 * stopped being updated after 4.18, which hid every later release from old
 * installs, so the higher versionCode wins. The bundled copy of the JSON in
 * an installed app always equals that app's own version: read the website's.
 */
export type AppVersionRecord = {
  versionCode?: number | string;
  versionName?: string;
  changelog?: string;
  downloadUrl?: string;
  forcedAt?: number | string;
  /**
   * Oldest build that still works with the server. Installs below it see a
   * blocking "Update required" dialog instead of breaking (e.g. before a
   * database change that old builds can't handle).
   */
  minVersionCode?: number | string;
};

const code = (r: AppVersionRecord | null | undefined) => {
  const n = Number(r?.versionCode);
  return Number.isFinite(n) ? n : -1;
};

export function newerVersion(
  ...records: Array<AppVersionRecord | null | undefined>
): AppVersionRecord | null {
  let best: AppVersionRecord | null = null;
  for (const r of records) {
    if (!r || code(r) < 0) continue;
    if (!best || code(r) > code(best)) best = r;
    // Same version from both: fill in what one lacks, and keep a forced re-prompt from either.
    else if (code(r) === code(best)) best = { ...r, ...best, forcedAt: best.forcedAt ?? r.forcedAt, versionName: best.versionName ?? r.versionName, changelog: best.changelog ?? r.changelog };
  }
  return best;
}

/** The live website's copy, never the one bundled in the app. */
export const LIVE_APP_VERSION_URL = "https://iiscshuttlers.github.io/IIScBadmintonClub/data/app-version.json";

/** The highest minimum build any source asks for, or 0 when none does. */
export function minimumVersionCode(...records: Array<AppVersionRecord | null | undefined>): number {
  let min = 0;
  for (const r of records) {
    const n = Number(r?.minVersionCode);
    if (Number.isFinite(n) && n > min) min = n;
  }
  return min;
}
