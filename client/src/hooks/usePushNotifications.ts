import { useEffect } from "react";
import { PushNotifications, type Channel } from "@capacitor/push-notifications";
import { Capacitor } from "@capacitor/core";
import { captureException, captureMessage } from "@/lib/monitoring";
import { supabase } from "@/lib/supabase";
import { biometricPromptClosed } from "@/lib/biometricAuth";
import {
  playSmashSound,
  playPointSound,
  playServeSound,
  playWhistleSound,
  playVictorySound,
} from "@/lib/sounds";

// onMessage() adds a new listener every call. enableWebPush() can run both
// automatically on load and again from the settings modal, so bind the
// foreground handler once or a single push fires duplicate sounds/toasts.
let foregroundHandlerBound = false;

/**
 * Turns on web/PWA push for this browser: requests Notification permission,
 * registers the FCM service worker, gets a token and saves it.
 *
 * Exported so the notification settings UI can run the exact same flow the app
 * runs automatically. Previously that modal's "Enable" button was native-only
 * and just told web users push wasn't supported.
 *
 * Returns true when push is active for this browser.
 */
export async function enableWebPush(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) return false;
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return false;

  try {
    // Don't re-prompt if the user already answered; requestPermission() resolves
    // immediately with the existing value, but this keeps the intent explicit.
    const permission =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();

    if (permission !== "granted") return false;

    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
    if (!vapidKey) {
      console.warn("[WebPush] VITE_FIREBASE_VAPID_KEY is missing. Web push won't work.");
      return false;
    }

    // Web push FCM token registration requires a secure HTTPS production origin.
    // On localhost or insecure HTTP, Google's FCM service returns 401 Unauthorized (missing authentication credential).
    const isLocalhost =
      typeof window !== "undefined" &&
      (window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1" ||
        window.location.protocol !== "https:");

    if (isLocalhost) {
      // Return true since permission is granted; local in-tab notifications work via showWebNotification
      return true;
    }

    // Register SW first at the correct subpath, THEN init messaging so
    // Firebase never attempts its own root-level SW registration.
    //
    // The scope must NOT be BASE_URL. vite-plugin-pwa is configured with
    // `selfDestroying: true`, so registerSW.js claims BASE_URL on every
    // page load with a worker whose activate handler calls
    // registration.unregister(). A scope holds exactly one registration,
    // so the two scripts overwrite each other and the self-destroying one
    // tears this registration down — getToken() then fails silently and
    // no web token is ever saved. A nested scope keeps them independent;
    // this is also the scope Firebase uses by default.
    const swRegistration = await navigator.serviceWorker.register(
      `${import.meta.env.BASE_URL}firebase-messaging-sw.js`,
      { scope: `${import.meta.env.BASE_URL}firebase-cloud-messaging-push-scope` }
    );

    // Firebase is only needed here, so it loads on first use, not at startup.
    const [{ getFirebaseMessaging }, { getToken, onMessage }] = await Promise.all([
      import("@/lib/firebase"),
      import("firebase/messaging"),
    ]);
    const messaging = getFirebaseMessaging();
    if (!messaging) return false;

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swRegistration,
    });

    if (!token) return false;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) {
        await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/register-push-token`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${session.access_token}`,
              "apikey": import.meta.env.VITE_SUPABASE_ANON_KEY,
            },
            body: JSON.stringify({ token, platform: "web" }),
          }
        );
      } else {
        console.warn("[WebPush] No active session, skipping token registration on backend.");
      }
    } catch (err) {
      console.warn("[WebPush] Failed to register web token:", err);
    }

    if (!foregroundHandlerBound) {
      foregroundHandlerBound = true;
      onMessage(messaging, (payload) => {
        console.log("[WebPush] Message received in foreground:", payload);
        const title = payload.notification?.title || "New Match Update";
        const body = payload.notification?.body || "Check out the latest action!";

        // Guess the right sound based on type/data if available
        const data = payload.data || {};
        const type = data.type || "";

        if (type === "match_confirmation") playPointSound();
        else if (type === "new_match") playSmashSound();
        else if (type === "serve" || type === "kudos") playServeSound();
        else if (type === "elo_milestone" || type === "top10") playVictorySound();
        else playWhistleSound();

        showWebNotification(title, body);
      });
    }

    return true;
  } catch (caught) {
    const err = caught as { name?: string; code?: string; message?: string };
    // Suppress expected errors on environments without valid FCM push credentials (AbortError, token-subscribe-failed, 401)
    if (
      err.name === "AbortError" ||
      err.code === "messaging/token-subscribe-failed" ||
      err.message?.includes("token-subscribe-failed") ||
      err.message?.includes("authentication credential") ||
      err.message?.includes("push service error")
    ) {
      // Silently ignore expected FCM subscription issues to keep console clean
    } else {
      console.warn("[WebPush] Failed to register web push:", err);
    }
    return false;
  }
}

/**
 * Registers for push notifications on native (Android/iOS via FCM)
 * AND requests Web Notification permission for PWA/browser users.
 */
export function usePushNotifications(userId: string | undefined) {
  // ─── Native Push (Android/iOS via Capacitor) ───
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !userId) return;

    const listenerHandles: Array<{ remove: () => Promise<void> | void }> = [];

    const createAndroidChannels = async () => {
      if (Capacitor.getPlatform() !== 'android') return;
      const channels: Channel[] = [
        { id: "notify_smash",   name: "Match notifications",  description: "New matches logged against you",            importance: 4, visibility: 1, sound: "smash.wav" },
        { id: "notify_point",   name: "Match confirmations",  description: "When your match result is confirmed",        importance: 4, visibility: 1, sound: "point.wav" },
        { id: "notify_serve",   name: "Match requests",       description: "Pings and match requests from other players",importance: 4, visibility: 1, sound: "serve.wav" },
        // High importance so call-to-court, schedule changes and match reminders pop up.
        // A channel's importance can't be raised after it exists, hence a new id
        // instead of changing notify_whistle (which stays for quieter news).
        { id: "match_alerts",   name: "Match alerts",         description: "Called to court, schedule changes and match reminders", importance: 4, visibility: 1, sound: "whistle.wav" },
        { id: "notify_whistle", name: "Announcements",        description: "Club announcements and news",   importance: 3, visibility: 1, sound: "whistle.wav" },
        { id: "notify_victory", name: "Achievements",         description: "ELO milestones, top-10, buddy requests",    importance: 3, visibility: 1, sound: "victory.wav" },
      ];
      for (const channel of channels) {
        try {
          await PushNotifications.createChannel(channel);
        } catch (e) {
          console.warn(`Failed to create channel ${channel.id}`, e);
        }
      }
    };

    const setup = async () => {
      try {
        // 1. Attach listeners FIRST — register() fires the "registration" event
        //    synchronously, so the listener must already be in place or the token
        //    is emitted before anyone is listening and never gets saved.
        listenerHandles.push(await PushNotifications.addListener("registration", async (token) => {
          if (userId && token.value) {
            console.log("[Push] Token received, registering via edge function. platform:", Capacitor.getPlatform());
            try {
              const { data: { session } } = await supabase.auth.getSession();
              if (session?.access_token) {
                const res = await fetch(
                  `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/register-push-token`,
                  {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      "Authorization": `Bearer ${session.access_token}`,
                      "apikey": import.meta.env.VITE_SUPABASE_ANON_KEY,
                    },
                    body: JSON.stringify({ token: token.value, platform: Capacitor.getPlatform() }),
                  }
                );
                const result = await res.json();
                if (!res.ok) {
                  console.error("[Push] Edge function token save failed:", result);
                  captureMessage(`[Push] Edge function token save failed: ${JSON.stringify(result)}`, "error");
                } else {
                  console.log("[Push] Token registered via edge function:", result);
                }
              } else {
                console.warn("[Push] No active session, skipping token registration on backend.");
              }
            } catch (err) {
              console.error("[Push] Failed to register token:", err);
              captureException(err, { extra: { context: "EdgeFunction_RegisterPushToken" } });
            }
          } else {
            console.warn("[Push] Registration event fired but userId or token is missing. userId:", userId);
            captureMessage(`[Push] Registration event fired but userId or token is missing. userId: ${userId}`, "warning");
          }
        }));

        listenerHandles.push(await PushNotifications.addListener("registrationError", (error) => {
          console.error("Error on registration: " + JSON.stringify(error));
          captureMessage(`Error on registration: ${JSON.stringify(error)}`, "error");
        }));

        listenerHandles.push(await PushNotifications.addListener(
          "pushNotificationReceived",
          async (notification) => {
            console.log("Push received: " + JSON.stringify(notification));
            // Capacitor automatically shows the foreground alert based on presentationOptions in capacitor.config.ts.
            // We just need to play the appropriate custom sound if needed.
            
            // Get channelId either from data or the root
            const channelId = notification.data?.channelId || (notification as typeof notification & { channelId?: string }).channelId || "notify_whistle";

            // Play the corresponding foreground sound
            if (channelId === "notify_smash") playSmashSound();
            else if (channelId === "notify_point") playPointSound();
            else if (channelId === "notify_serve") playServeSound();
            else if (channelId === "notify_victory") playVictorySound();
            else playWhistleSound();
          },
        ));

        // 2. Create Android channels before registering
        await createAndroidChannels();

        // 3. Check permissions. On first login the status is "prompt", so request
        //    automatically — notifications should be on by default. If the user has
        //    explicitly denied, requestPermissions() resolves immediately with the
        //    existing "denied" and shows no dialog, so this never nags.
        let permStatus = await PushNotifications.checkPermissions();
        if (permStatus.receive === "prompt" || permStatus.receive === "prompt-with-rationale") {
          await biometricPromptClosed();
          permStatus = await PushNotifications.requestPermissions();
        }
        if (permStatus.receive !== "granted") {
          return; // Denied, or dismissed. User can enable later in settings.
        }

        await PushNotifications.register();
      } catch (err) {
        console.warn("Failed to register push notifications", err);
        captureException(err, { extra: { context: "PushNotifications.register" } });
      }
    };

    setup();

    // Refresh token periodically to prevent FCM expiration (~7 days without refresh)
    const refreshInterval = setInterval(() => {
      PushNotifications.register().catch((err) =>
        console.warn("Push token refresh failed", err),
      );
    }, 6 * 60 * 60 * 1000);

    return () => {
      clearInterval(refreshInterval);
      for (const handle of listenerHandles) void handle.remove();
    };
  }, [userId]);

  // ─── Web/PWA Browser Notifications ───
  // Already allowed: refresh this browser's token. Not decided yet: ask only
  // from a button at a helpful moment (AlertsNudge / lib/pushAlerts.ts). Browsers ignore or
  // quietly block permission requests that don't come from a tap.
  useEffect(() => {
    if (Capacitor.isNativePlatform() || !userId) return;
    if (!("Notification" in window)) return;
    if (Notification.permission === "granted") void enableWebPush();
  }, [userId]);
}

/**
 * Show a browser notification for web/PWA users.
 * Works when the tab is in the background.
 */
export function showWebNotification(
  title: string,
  body: string,
  onClick?: () => void,
) {
  if (Capacitor.isNativePlatform()) return;
  if (!("Notification" in window)) return;
  // Never ask here: a request without a tap is ignored by most browsers.
  if (Notification.permission !== "granted") return;

  try {
    const notification = new Notification(title, {
      body,
      icon: `${import.meta.env.BASE_URL || "/"}icon-192.png`,
      badge: `${import.meta.env.BASE_URL || "/"}icon-192.png`,
      tag: "match-alert", // Replaces previous notification with same tag
      requireInteraction: false,
    });

    if (onClick) {
      notification.onclick = () => {
        window.focus();
        onClick();
        notification.close();
      };
    }

    // Auto-close after 8 seconds
    setTimeout(() => notification.close(), 8000);
  } catch (e) {
    console.warn("[WebPush] Failed to show notification:", e);
  }
}
