import { Capacitor } from "@capacitor/core";
import { isAuthRetryableFetchError, type Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

/**
 * Biometric (fingerprint / face) unlock for returning users.
 *
 * Native-only by design. Every entry point returns early on web/PWA, and the
 * plugin is pulled in with a dynamic import so the browser bundle never loads
 * or evaluates it — the website is unaffected whether or not the plugin
 * resolves.
 *
 * What is stored is the Supabase *refresh token*, never the password. It lives
 * in the platform keystore (Android Keystore / iOS Keychain) behind a biometric
 * prompt.
 *
 * The token only works while its server session lives, and every Supabase
 * signOut() ends that session, `scope: "local"` included. So signing out of an
 * enrolled account must go through lib/signOut.ts, which clears this device
 * without telling the server.
 *
 * One account per device: the enrolled one. Another member signing in on the
 * same phone never replaces it.
 */

const SERVER = "iiscshuttlers.biometric";
const ENABLED_KEY = "iisc_biometric_enabled";
const EMAIL_KEY = "iisc_biometric_email";
const USER_KEY = "iisc_biometric_user";
/** Wrong-finger tries before the prompt closes (the plugin's default is 1). */
const MAX_ATTEMPTS = 5;

type NativeBiometricApi = typeof import("@capgo/capacitor-native-biometric")["NativeBiometric"];

type PluginWrapper = { instance: NativeBiometricApi };

/** Lazily resolve the plugin. Returns null on web or if the plugin is missing. */
async function getPluginWrapper(): Promise<PluginWrapper | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const mod = await import("@capgo/capacitor-native-biometric");
    return { instance: mod.NativeBiometric };
  } catch (e) {
    console.warn("[Biometric] Plugin unavailable:", e);
    return null;
  }
}

function readFlag(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeFlag(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode / storage disabled — biometric simply stays off */
  }
}

/** Whether the user has opted in on this device. Cheap, synchronous. */
export function isBiometricEnabled(): boolean {
  return Capacitor.isNativePlatform() && readFlag(ENABLED_KEY) === "true";
}

/** The email tied to the stored credential, for display on the sign-in button. */
export function getBiometricEmail(): string | null {
  return readFlag(EMAIL_KEY);
}

type AccountRef = { id?: string | null; email?: string | null } | null | undefined;

/** Whether the enrolled account on this device is this one. */
export function isBiometricEnabledFor(user: AccountRef): boolean {
  if (!isBiometricEnabled() || !user) return false;
  const ownerId = readFlag(USER_KEY);
  if (ownerId) return ownerId === user.id;
  // Enrolled before the user id was remembered.
  const ownerEmail = readFlag(EMAIL_KEY);
  return !!ownerEmail && ownerEmail.toLowerCase() === user.email?.toLowerCase();
}

function rememberOwner(session: Session) {
  writeFlag(USER_KEY, session.user.id);
  writeFlag(EMAIL_KEY, session.user.email ?? null);
}

/** Settles when the latest fingerprint prompt has closed; never rejects. */
let lastPrompt: Promise<void> = Promise.resolve();

/** Resolves once no fingerprint prompt is open. Another system dialog on top cancels it. */
export function biometricPromptClosed(): Promise<void> {
  return lastPrompt;
}

function verifyFinger(plugin: NativeBiometricApi, options: { reason: string; title: string; subtitle?: string }) {
  const prompt = Promise.resolve(plugin.verifyIdentity({ ...options, maxAttempts: MAX_ATTEMPTS }));
  lastPrompt = prompt.then(() => {}, () => {});
  return prompt;
}

/** Why the prompt closed without a match (codes: the plugin's BiometricAuthError). */
function promptFailure(e: unknown): "cancelled" | "interrupted" | "locked" | "unavailable" {
  const code = String((e as { code?: unknown } | null)?.code ?? "");
  if (code === "2" || code === "4") return "locked";
  if (code === "15") return "interrupted"; // another dialog, screen lock or timeout
  if (code === "1" || code === "3" || code === "14") return "unavailable";
  return "cancelled";
}

/** Whether this device has usable biometric hardware and an enrolled identity. */
export async function isBiometricAvailable(): Promise<boolean> {
  const wrapper = await getPluginWrapper();
  if (!wrapper) return false;
  const NativeBiometric = wrapper.instance;
  try {
    const result = await NativeBiometric.isAvailable();
    return !!result?.isAvailable;
  } catch (e) {
    console.warn("[Biometric] isAvailable check failed:", e);
    return false;
  }
}

export type BiometricEnableResult = "ok" | "cancelled" | "interrupted" | "locked" | "unavailable" | "failed";

export const BIOMETRIC_ENABLE_ERRORS: Record<Exclude<BiometricEnableResult, "ok" | "cancelled">, string> = {
  interrupted: "The fingerprint check was interrupted. You can turn it on in Settings.",
  locked: "Too many failed tries. Wait a moment and try again.",
  unavailable: "Fingerprint isn't available on this phone right now.",
  failed: "Couldn't turn on fingerprint sign-in. Try again.",
};

/**
 * Opt in: verifies identity once, then stores the session's refresh token.
 * Replaces whichever account was enrolled before.
 */
export async function enableBiometricLogin(session: Session | null): Promise<BiometricEnableResult> {
  const wrapper = await getPluginWrapper();
  if (!wrapper) return "unavailable";
  const NativeBiometric = wrapper.instance;
  if (!session?.refresh_token || !session.user?.email) return "failed";

  try {
    await verifyFinger(NativeBiometric, {
      reason: "Confirm it's you to enable fingerprint sign-in",
      title: "Enable Fingerprint Sign-In",
      subtitle: session.user.email,
    });
  } catch (e) {
    console.warn("[Biometric] Enable cancelled or failed:", e);
    return promptFailure(e);
  }

  try {
    // The token may have rotated while the prompt was open.
    const { data } = await supabase.auth.getSession();
    const latest = data.session?.user.id === session.user.id ? data.session : session;
    await NativeBiometric.setCredentials({
      username: session.user.email,
      password: latest.refresh_token,
      server: SERVER,
    });
    rememberOwner(latest);
    writeFlag(ENABLED_KEY, "true");
    return "ok";
  } catch (e) {
    console.warn("[Biometric] Couldn't save the credential:", e);
    return "failed";
  }
}

/** Opt out and wipe the stored credential. Safe to call unconditionally. */
export async function disableBiometricLogin(): Promise<void> {
  writeFlag(ENABLED_KEY, null);
  writeFlag(EMAIL_KEY, null);
  writeFlag(USER_KEY, null);

  const wrapper = await getPluginWrapper();
  if (!wrapper) return;
  const NativeBiometric = wrapper.instance;
  try {
    await NativeBiometric.deleteCredentials({ server: SERVER });
  } catch (e) {
    console.warn("[Biometric] Failed to clear stored credentials:", e);
  }
}

/**
 * Prompt for biometrics and exchange the stored refresh token for a session.
 *
 * Supabase rotates refresh tokens on every use, so the freshly issued one is
 * written back immediately — otherwise the stored token would be spent and the
 * next biometric sign-in would fail.
 */
export type BiometricSignInResult = "ok" | "cancelled" | "interrupted" | "locked" | "expired" | "offline" | "unavailable";

export async function biometricSignIn(): Promise<BiometricSignInResult> {
  const wrapper = await getPluginWrapper();
  if (!wrapper || !isBiometricEnabled()) return "unavailable";
  // Otherwise the client retries for about half a minute before giving up.
  if (!navigator.onLine) return "offline";
  const NativeBiometric = wrapper.instance;

  let refreshToken: string;
  try {
    await verifyFinger(NativeBiometric, {
      reason: "Sign in to IISc Badminton Club",
      title: "Fingerprint Sign-In",
      subtitle: getBiometricEmail() ?? undefined,
    });
  } catch (e) {
    console.warn("[Biometric] Verification cancelled or failed:", e);
    return promptFailure(e);
  }

  try {
    const credentials = await NativeBiometric.getCredentials({ server: SERVER });
    if (!credentials?.password) throw new Error("Empty credential");
    refreshToken = credentials.password;
  } catch (e) {
    console.warn("[Biometric] Stored credential unreadable, clearing enrolment:", e);
    await disableBiometricLogin();
    return "expired";
  }

  try {
    const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session) throw error ?? new Error("No session returned");

    await storeRefreshToken(data.session);
    return "ok";
  } catch (e) {
    // No answer from the server says nothing about the token: keep it.
    const status = (e as { status?: number } | null)?.status;
    if (isAuthRetryableFetchError(e) || status === undefined || status === 429 || status >= 500) {
      console.warn("[Biometric] Couldn't reach the server, enrolment kept:", e);
      return "offline";
    }
    // Token revoked, expired, or already rotated elsewhere. Force re-enrolment
    // rather than leaving a credential that can never succeed.
    console.warn("[Biometric] Refresh token rejected, clearing enrolment:", e);
    await disableBiometricLogin();
    return "expired";
  }
}

/**
 * Keep the stored token in step with Supabase's rotation. Call on TOKEN_REFRESHED.
 * Only for the enrolled account: false (and nothing stored) for anyone else.
 */
export async function storeRefreshToken(session: Session | null): Promise<boolean> {
  if (!session?.refresh_token || !session.user?.email || !isBiometricEnabledFor(session.user)) return false;

  const wrapper = await getPluginWrapper();
  if (!wrapper) return false;
  const NativeBiometric = wrapper.instance;

  try {
    await NativeBiometric.setCredentials({
      username: session.user.email,
      password: session.refresh_token,
      server: SERVER,
    });
    rememberOwner(session);
    return true;
  } catch (e) {
    console.warn("[Biometric] Failed to refresh stored credential:", e);
    return false;
  }
}
