import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { fetchSiteData } from "@/lib/siteData";
import { LIVE_APP_VERSION_URL, minimumVersionCode, newerVersion, type AppVersionRecord } from "@/lib/appVersion";

export type AppUpdateInfo = {
  versionName: string;
  changelog: string;
  downloadUrl: string;
  /** Unique token for this specific prompt to track dismissals. */
  promptToken: string;
  /** This build is below the minimum the server supports: the dialog can't be dismissed. */
  required: boolean;
};

type AppUpdateContextValue = {
  /** The available update, or null when the app is up to date. */
  updateInfo: AppUpdateInfo | null;
  /** Whether the update dialog should currently be shown. */
  isDialogOpen: boolean;
  /** Manually open the update dialog (e.g. from the Menu). */
  openUpdateDialog: () => void;
  /** Dismiss / close the update dialog temporarily (until next app launch). */
  dismissUpdate: () => void;
  /** Skip this specific update version permanently. */
  skipUpdate: (promptToken: string) => void;
};

const AppUpdateContext = createContext<AppUpdateContextValue>({
  updateInfo: null,
  isDialogOpen: false,
  openUpdateDialog: () => {},
  dismissUpdate: () => {},
  skipUpdate: () => {},
});

const DONT_REMIND_KEY = "iisc_dont_remind_update";

// Marks that the auto-prompt has already been shown for a given build during
// this app launch. sessionStorage survives an in-app reload (pull-to-refresh)
// but is cleared when the app is fully closed and reopened — so the user is
// auto-prompted only once per app open, not on every refresh.
const AUTO_PROMPT_KEY = "iisc_update_prompt_shown";

export function AppUpdateProvider({ children }: { children: ReactNode }) {
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const check = async () => {
      try {
        // The admin record and the live website's release file: newest wins
        // (lib/appVersion explains why both).
        const [info, record, website] = await Promise.all([
          CapApp.getInfo(),
          fetchSiteData<AppVersionRecord>("app_version", null).catch(() => null),
          fetch(LIVE_APP_VERSION_URL, { cache: "no-store" })
            .then((r) => (r.ok ? (r.json() as Promise<AppVersionRecord>) : null))
            .catch(() => null),
        ]);
        const latest = newerVersion(record, website);
        if (!latest) return;

        const installed = Number.parseInt(info.build, 10);
        const required = Number(latest?.versionCode);
        if (!Number.isFinite(installed) || !Number.isFinite(required)) return;
        const mustUpdate = installed < minimumVersionCode(record, website);

        if (installed < required) {
          setUpdateInfo({
            versionName: latest.versionName ?? String(required),
            changelog: latest.changelog ?? "",
            downloadUrl:
              latest.downloadUrl ??
              "https://play.google.com/store/apps/details?id=shuttlers.iisc.com",
            promptToken: `${required}:${latest?.forcedAt ?? ""}`,
            required: mustUpdate,
          });

          // Below the supported minimum: always show it, it can't be skipped.
          if (mustUpdate) {
            setIsDialogOpen(true);
            return;
          }

          // Re-prompt when the admin forces again, even at the same version:
          // `forcedAt` changes on every force, so a user who dismissed once is
          // asked again. Without it, keying on versionCode alone meant a repeat
          // force was silently swallowed.
          const promptToken = `${required}:${latest?.forcedAt ?? ""}`;
          
          const isPermanentlySkipped = localStorage.getItem(DONT_REMIND_KEY) === promptToken;
          
          if (!isPermanentlySkipped && sessionStorage.getItem(AUTO_PROMPT_KEY) !== promptToken) {
            sessionStorage.setItem(AUTO_PROMPT_KEY, promptToken);
            setIsDialogOpen(true);
          }
        } else {
          setUpdateInfo(null);
        }
      } catch {
        // Update checks should never block the app.
      }
    };

    check();

    // Android resumes the app rather than cold-starting it, so a mount-only
    // check could go days without running — an admin forcing an update saw
    // nothing happen. Re-check whenever the app comes back to the foreground.
    const listener = CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) check();
    });

    return () => { listener.then((l) => l.remove()).catch(() => {}); };
  }, []);

  const openUpdateDialog = useCallback(() => setIsDialogOpen(true), []);
  // A required update stays on screen (the Play Store opens from its button).
  const dismissUpdate = useCallback(() => {
    if (!updateInfo?.required) setIsDialogOpen(false);
  }, [updateInfo]);
  const skipUpdate = useCallback((promptToken: string) => {
    localStorage.setItem(DONT_REMIND_KEY, promptToken);
    setIsDialogOpen(false);
  }, []);

  return createElement(
    AppUpdateContext.Provider,
    { value: { updateInfo, isDialogOpen, openUpdateDialog, dismissUpdate, skipUpdate } },
    children,
  );
}

export function useAppUpdate() {
  return useContext(AppUpdateContext);
}
