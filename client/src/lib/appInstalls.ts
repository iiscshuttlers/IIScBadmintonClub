/**
 * Which app version each install runs (migration 20261222180000). The app
 * reports on start, on coming back to the foreground and after sign-in, but
 * sends at most once a day per install unless its version or signed-in member
 * changed. Pure helpers here; I/O lives in services/appInstalls.ts.
 */

export type InstallPlatform = "android" | "web";

export interface InstallReport {
  platform: InstallPlatform;
  versionName: string | null;
  build: number | null;
  signedIn: boolean;
  playerId: string | null;
}

/** Kept on the device (Capacitor Preferences: SharedPreferences on Android, localStorage on the web). */
export const INSTALL_ID_KEY = "iisc_install_id";
export const LAST_REPORT_KEY = "iisc_install_last_report";
export const REPORT_EVERY_MS = 24 * 60 * 60_000;
/** The build the admin panel compares against by default (v4.40). */
export const DEFAULT_BELOW_BUILD = 440;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isInstallId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** A random v4 UUID (crypto.randomUUID where available). */
export function newInstallId(random: () => number = Math.random): string {
  if (random === Math.random && typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(random() * 16);
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** A positive whole build number, or null. */
export function parseBuild(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  return Number.isInteger(n) && n > 0 && n <= 1_000_000 ? n : null;
}

/** Version names the server keeps ("4.40"); anything else is dropped. */
export function cleanVersionName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return v && v.length <= 20 && /^[0-9A-Za-z._-]+$/.test(v) ? v : null;
}

/** What changes the report: a new version, or a different member (or none). */
export function reportKey(r: InstallReport): string {
  return [r.platform, r.versionName ?? "", r.build ?? "", r.signedIn ? "in" : "out", r.playerId ?? "-"].join("|");
}

export interface LastReport {
  at: number;
  key: string;
}

export function parseLastReport(raw: string | null | undefined): LastReport | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<LastReport>;
    return typeof v?.at === "number" && Number.isFinite(v.at) && typeof v.key === "string" ? { at: v.at, key: v.key } : null;
  } catch {
    return null;
  }
}

/** Send when nothing was sent yet, something changed, or a day has passed. */
export function shouldReport(last: LastReport | null, key: string, now: number): boolean {
  if (!last || last.key !== key) return true;
  // A clock moved backwards counts as due too.
  return now - last.at >= REPORT_EVERY_MS || now < last.at;
}

/**
 * Only signed-in sessions report (record_app_install refuses anonymous calls,
 * so nobody can flood the install counts from outside the club).
 */
export function isReportable(r: Pick<InstallReport, "platform" | "signedIn">): boolean {
  return r.signedIn;
}

// ── Admin summary (app_install_summary) ──────────────────────────────────

export interface InstallVersionRow {
  platform: InstallPlatform;
  versionName: string | null;
  build: number | null;
  installs: number;
  signedOut: number;
  members: number;
  lastSeen: string | null;
}

export interface BelowMember {
  playerId: string;
  name: string | null;
  platform: InstallPlatform;
  versionName: string | null;
  build: number | null;
  lastSeen: string | null;
}

export interface InstallSummary {
  days: number;
  belowBuild: number;
  versions: InstallVersionRow[];
  totals: { installs: number; android: number; web: number; signedOutAndroid: number; members: number };
  pushTokens: { total: number; android: number; refreshed: number; members: number };
  belowMembers: BelowMember[];
  belowSignedOut: number;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const platformOf = (v: unknown): InstallPlatform => (v === "android" ? "android" : "web");
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(rec) : []);

/** Defensive parse of app_install_summary's JSON. */
export function parseInstallSummary(raw: unknown, fallbackBelow = DEFAULT_BELOW_BUILD): InstallSummary {
  const o = rec(raw);
  const totals = rec(o.totals);
  const push = rec(o.push_tokens);
  return {
    days: num(o.days) || 30,
    belowBuild: parseBuild(o.below_build) ?? fallbackBelow,
    versions: rows(o.versions).map((r) => ({
      platform: platformOf(r.platform),
      versionName: text(r.version_name),
      build: parseBuild(r.build),
      installs: num(r.installs),
      signedOut: num(r.signed_out),
      members: num(r.members),
      lastSeen: text(r.last_seen),
    })),
    totals: {
      installs: num(totals.installs),
      android: num(totals.android),
      web: num(totals.web),
      signedOutAndroid: num(totals.signed_out_android),
      members: num(totals.members),
    },
    pushTokens: {
      total: num(push.total),
      android: num(push.android),
      refreshed: num(push.refreshed),
      members: num(push.members),
    },
    belowMembers: rows(o.below_members)
      .filter((r) => typeof r.player_id === "string")
      .map((r) => ({
        playerId: r.player_id as string,
        name: text(r.name),
        platform: platformOf(r.platform),
        versionName: text(r.version_name),
        build: parseBuild(r.build),
        lastSeen: text(r.last_seen),
      })),
    belowSignedOut: num(o.below_signed_out),
  };
}

/** "4.40 (440)", "4.40", "build 440" or "unknown". */
export function versionLabel(versionName: string | null, build: number | null): string {
  if (versionName && build) return `${versionName} (${build})`;
  if (versionName) return versionName;
  if (build) return `build ${build}`;
  return "unknown";
}
