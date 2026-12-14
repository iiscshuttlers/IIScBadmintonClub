import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { enableWebPush } from "@/hooks/usePushNotifications";

/**
 * Whether this device can get push alerts, for the "Turn on alerts" nudges.
 *   granted      alerts are on
 *   prompt       never asked (or dismissed): a tap can ask now
 *   denied       blocked in phone or browser settings: don't nag
 *   unsupported  this browser can't receive push
 *
 * The Android app asks once at sign-in (usePushNotifications); browsers only
 * honour a request that follows a tap, so on the web only these nudges ask, at the
 * moments people care: entering a tournament, following, checking in.
 */
export type AlertsState = "granted" | "prompt" | "denied" | "unsupported";

export async function getAlertsState(): Promise<AlertsState> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { receive } = await PushNotifications.checkPermissions();
      if (receive === "granted") return "granted";
      if (receive === "denied") return "denied";
      return "prompt";
    }
    if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) return "unsupported";
    if (Notification.permission === "granted") return "granted";
    if (Notification.permission === "denied") return "denied";
    return "prompt";
  } catch {
    return "unsupported";
  }
}

/** Ask for permission (must run from a tap) and register this device's push token. */
export async function turnOnAlerts(): Promise<AlertsState> {
  try {
    if (Capacitor.isNativePlatform()) {
      let perm = await PushNotifications.checkPermissions();
      if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") {
        perm = await PushNotifications.requestPermissions();
      }
      if (perm.receive !== "granted") return perm.receive === "denied" ? "denied" : "prompt";
      // usePushNotifications' "registration" listener saves the token.
      await PushNotifications.register();
      return "granted";
    }
    if (!("Notification" in window)) return "unsupported";
    if (Notification.permission === "denied") return "denied";
    const ok = await enableWebPush();
    if (ok) return "granted";
    // Re-read: the request above may have changed it (TS narrowed it earlier).
    const after = Notification.permission as NotificationPermission;
    return after === "denied" ? "denied" : "prompt";
  } catch {
    return "unsupported";
  }
}
