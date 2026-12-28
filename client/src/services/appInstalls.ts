import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_BELOW_BUILD,
  INSTALL_ID_KEY,
  LAST_REPORT_KEY,
  cleanVersionName,
  isInstallId,
  isReportable,
  newInstallId,
  parseBuild,
  parseInstallSummary,
  parseLastReport,
  reportKey,
  shouldReport,
  type InstallPlatform,
  type InstallReport,
  type InstallSummary,
} from "@/lib/appInstalls";

/**
 * Install version records (migration 20261222180000), called untyped until
 * the generated types catch up. Never throws into the app and never prompts:
 * a missing function (PGRST202) or a network error just skips this round.
 */

type RpcError = { message: string; code?: string };
const untyped = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;
};

const MISSING = ["PGRST202", "PGRST205", "42P01", "42883", "42703"];

function platform(): InstallPlatform | null {
  if (!Capacitor.isNativePlatform()) return "web";
  return Capacitor.getPlatform() === "android" ? "android" : null;
}

async function versionOf(p: InstallPlatform): Promise<{ versionName: string | null; build: number | null }> {
  if (p === "android") {
    const info = await CapApp.getInfo();
    return { versionName: cleanVersionName(info.version), build: parseBuild(info.build) };
  }
  // The website build: the release it was built from (data/app-version.json, see vite.config.ts).
  return {
    versionName: cleanVersionName(import.meta.env.VITE_APP_VERSION_NAME),
    build: parseBuild(import.meta.env.VITE_APP_VERSION_CODE),
  };
}

async function installId(): Promise<string> {
  const { value } = await Preferences.get({ key: INSTALL_ID_KEY });
  if (isInstallId(value)) return value;
  const id = newInstallId();
  await Preferences.set({ key: INSTALL_ID_KEY, value: id });
  return id;
}

let queue: Promise<void> = Promise.resolve();

/**
 * Sends this install's version if it's due (lib/appInstalls shouldReport).
 * Safe to call often: calls run one after another, and each sees what the
 * previous one stored, so a burst sends at most once.
 */
export function reportInstallIfDue(who: { signedIn: boolean; playerId: string | null }, now = Date.now()): Promise<void> {
  queue = queue.then(() => run(who, now));
  return queue;
}

async function run(who: { signedIn: boolean; playerId: string | null }, now: number): Promise<void> {
  try {
    const p = platform();
    if (!p) return;
    const base = { platform: p, signedIn: who.signedIn, playerId: who.signedIn ? who.playerId : null };
    if (!isReportable(base)) return;
    const report: InstallReport = { ...base, ...(await versionOf(p)) };
    const key = reportKey(report);
    const last = parseLastReport((await Preferences.get({ key: LAST_REPORT_KEY })).value);
    if (!shouldReport(last, key, now)) return;

    const { error } = await untyped.rpc("record_app_install", {
      p_install_id: await installId(),
      p_platform: report.platform,
      p_version_name: report.versionName,
      p_build: report.build,
      p_player_id: report.playerId,
    });
    // Not applied yet counts as done for today, so a missing function isn't asked every start.
    if (error && !MISSING.includes(error.code ?? "")) return;
    await Preferences.set({ key: LAST_REPORT_KEY, value: JSON.stringify({ at: now, key }) });
  } catch {
    // Recording is best effort; the app never waits on it.
  }
}

export async function fetchAppInstallSummary(
  belowBuild = DEFAULT_BELOW_BUILD,
  days = 30,
): Promise<{ available: boolean; summary: InstallSummary | null }> {
  const { data, error } = await untyped.rpc("app_install_summary", { p_below_build: belowBuild, p_days: days });
  if (error) {
    if (MISSING.includes(error.code ?? "")) return { available: false, summary: null };
    throw new Error(error.message);
  }
  return { available: true, summary: parseInstallSummary(data, belowBuild) };
}
