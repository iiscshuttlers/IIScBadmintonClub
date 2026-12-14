/**
 * The one place the edge functions talk to the FCM HTTP v1 API:
 * - getFcmAccessToken(): Google OAuth token, cached per isolate until shortly
 *   before it expires (one OAuth round trip per hour, not per send).
 * - sendFcm(message): one send with a 10 s timeout; removes the token from
 *   user_push_tokens when FCM says it is dead (isDeadToken).
 * - sendToTokens(tokens, build): many sends, a few at a time, stopping early on
 *   an auth/config failure that would fail every send.
 */
import { importPKCS8, SignJWT } from "https://esm.sh/jose@5.2.2";
import type { AndroidChannel } from "./channels.ts";

/** Every outside call (FCM, Google OAuth) gives up after this long. */
export const OUTSIDE_CALL_TIMEOUT_MS = 10_000;

/**
 * Decide whether an FCM send failure means the *token* is dead and should be
 * deleted from `user_push_tokens`.
 *
 * This deliberately does NOT treat every HTTP 400 as a stale token. In the v1
 * API a 400 is `INVALID_ARGUMENT`, which is overwhelmingly a malformed
 * *message payload* — a bad `android`/`webpush` field, an unknown key, etc.
 * Since the same payload is sent to every recipient, treating 400 as "stale"
 * deletes every push token in the database on the first bad deploy, and push
 * then stays silently broken until each user reinstalls or re-opens the app.
 *
 * Only these mean the token itself is gone:
 *   - HTTP 404 / `NOT_FOUND` / errorCode `UNREGISTERED` — app uninstalled or
 *     the token was rotated.
 *   - HTTP 400 whose error message specifically blames the token field.
 */
export function isDeadToken(status: number, body: string): boolean {
  if (status === 404) return true;
  if (status !== 400) return false;

  let errorCode = "";
  let message = "";
  try {
    const parsed = JSON.parse(body);
    message = String(parsed?.error?.message ?? "");
    const details = parsed?.error?.details;
    if (Array.isArray(details)) {
      for (const d of details) {
        if (d?.errorCode) errorCode = String(d.errorCode);
        // INVALID_ARGUMENT details carry the offending field path.
        const violations = d?.fieldViolations;
        if (Array.isArray(violations)) {
          for (const v of violations) message += ` ${String(v?.field ?? "")}`;
        }
      }
    }
  } catch {
    // Non-JSON error body — fall back to the raw text.
    message = body;
  }

  if (errorCode === "UNREGISTERED" || errorCode === "INVALID_REGISTRATION") {
    return true;
  }

  // e.g. "The registration token is not a valid FCM registration token"
  // or a fieldViolation on "message.token".
  return /registration token|message\.token\b/i.test(message);
}

/**
 * True when the failure is a payload/config problem affecting *all* recipients,
 * so callers can stop hammering FCM with the rest of the token list.
 */
export function isFatalSendError(status: number): boolean {
  return status === 401 || status === 403;
}

// ── Sending ──────────────────────────────────────────────────────────────────

/** The only client surface needed to delete a dead token (any supabase-js version). */
// deno-lint-ignore no-explicit-any
export type TokenStore = { from: (table: string) => any };

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

let serviceAccountCache: ServiceAccount | null | undefined;

function serviceAccount(): ServiceAccount | null {
  if (serviceAccountCache !== undefined) return serviceAccountCache;
  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
  if (!raw) {
    serviceAccountCache = null;
    return null;
  }
  try {
    const sa = JSON.parse(raw) as ServiceAccount;
    serviceAccountCache = sa?.project_id && sa?.client_email && sa?.private_key ? sa : null;
  } catch (e) {
    console.error("[fcm] FIREBASE_SERVICE_ACCOUNT is not valid JSON", e);
    serviceAccountCache = null;
  }
  return serviceAccountCache;
}

/** True when FIREBASE_SERVICE_ACCOUNT is set and readable. */
export function fcmConfigured(): boolean {
  return serviceAccount() !== null;
}

/** Refresh this long before Google's expiry so a send never carries a stale token. */
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
let tokenCache: { token: string; expiresAt: number } | null = null;
let tokenInFlight: Promise<string> | null = null;

async function fetchAccessToken(sa: ServiceAccount): Promise<string> {
  const privateKey = await importPKCS8(sa.private_key, "RS256");
  const jwt = await new SignJWT({
    iss: sa.client_email,
    sub: sa.client_email,
    aud: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/firebase.messaging",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
    signal: AbortSignal.timeout(OUTSIDE_CALL_TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    throw new Error(`Google OAuth error ${res.status}: ${data?.error_description ?? data?.error ?? "no token"}`);
  }
  const lifetimeMs = Number(data.expires_in ?? 3600) * 1000;
  tokenCache = { token: data.access_token as string, expiresAt: Date.now() + lifetimeMs };
  return tokenCache.token;
}

/**
 * A Google OAuth access token for FCM, cached for the life of the isolate.
 * Throws when FIREBASE_SERVICE_ACCOUNT is missing or Google refuses.
 */
export async function getFcmAccessToken(): Promise<string> {
  const sa = serviceAccount();
  if (!sa) throw new Error("FIREBASE_SERVICE_ACCOUNT is not set");
  if (tokenCache && tokenCache.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()) return tokenCache.token;
  // Concurrent callers share one OAuth request.
  tokenInFlight ??= fetchAccessToken(sa).finally(() => {
    tokenInFlight = null;
  });
  return await tokenInFlight;
}

export interface FcmMessage {
  token: string;
  notification?: { title: string; body: string; image?: string };
  /** FCM data values must be strings. */
  data?: Record<string, string>;
  android?: Record<string, unknown>;
  webpush?: Record<string, unknown>;
  apns?: Record<string, unknown>;
}

export interface FcmResult {
  ok: boolean;
  /** HTTP status, or 0 when FCM was not reached (timeout, network, no credentials). */
  status: number;
  /** FCM's error text ("" on success). */
  body: string;
  /** The token is gone (uninstalled / rotated). */
  deadToken: boolean;
  /** Auth/config failure: every other send would fail the same way. */
  fatal: boolean;
}

/** Remove a token FCM reported dead. */
export async function removeDeadToken(store: TokenStore, token: string): Promise<void> {
  const { error } = await store.from("user_push_tokens").delete().eq("token", token);
  if (error) console.error("[fcm] could not delete dead token", error);
}

/**
 * The standard push: Android heads-up on the given channel, web icon, iOS
 * immediate. Data values are stringified (FCM rejects other types).
 */
export function buildPushMessage(p: {
  token: string;
  title: string;
  body: string;
  channel: AndroidChannel;
  data?: Record<string, unknown>;
  image?: string | null;
}): FcmMessage {
  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.data ?? {})) {
    if (v !== undefined && v !== null) data[k] = String(v);
  }
  return {
    token: p.token,
    notification: { title: p.title, body: p.body, ...(p.image ? { image: p.image } : {}) },
    data,
    android: { priority: "high", notification: { channel_id: p.channel } },
    webpush: { headers: { Urgency: "high" }, notification: { icon: "icon-192.png", badge: "icon-192.png" } },
    apns: { headers: { "apns-priority": "10" } },
  };
}

/**
 * Send one FCM message. Never throws. With `store`, a dead token is deleted
 * from user_push_tokens on the spot.
 */
export async function sendFcm(message: FcmMessage, opts: { store?: TokenStore } = {}): Promise<FcmResult> {
  const sa = serviceAccount();
  if (!sa) return { ok: false, status: 0, body: "FIREBASE_SERVICE_ACCOUNT is not set", deadToken: false, fatal: true };

  let accessToken: string;
  try {
    accessToken = await getFcmAccessToken();
  } catch (e) {
    return { ok: false, status: 0, body: `OAuth: ${(e as Error)?.message ?? e}`, deadToken: false, fatal: true };
  }

  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ message }),
      signal: AbortSignal.timeout(OUTSIDE_CALL_TIMEOUT_MS),
    });
    if (res.ok) {
      await res.body?.cancel();
      return { ok: true, status: res.status, body: "", deadToken: false, fatal: false };
    }
    const body = await res.text();
    // A revoked/expired cached token: fetch a fresh one next time.
    if (res.status === 401) tokenCache = null;
    const deadToken = isDeadToken(res.status, body);
    if (deadToken && opts.store) await removeDeadToken(opts.store, message.token);
    return { ok: false, status: res.status, body, deadToken, fatal: isFatalSendError(res.status) };
  } catch (e) {
    // Timeout or network failure: this send failed, the token is not to blame.
    return { ok: false, status: 0, body: String((e as Error)?.message ?? e), deadToken: false, fatal: false };
  }
}

export interface SendSummary {
  /** Unique tokens tried. */
  total: number;
  sent: number;
  failed: number;
  /** Dead tokens found (and deleted when a store was given). */
  dead: number;
  /** Stopped early on an auth/config failure. */
  fatal: boolean;
  /** First few error texts, for logs and admin replies. */
  errors: string[];
}

/**
 * Send to many tokens (duplicates dropped), `concurrency` at a time. Stops
 * after a batch that hit an auth/config failure. Never throws.
 */
export async function sendToTokens(
  tokens: string[],
  build: (token: string) => FcmMessage,
  opts: { store?: TokenStore; concurrency?: number } = {},
): Promise<SendSummary> {
  const unique = [...new Set(tokens.filter(Boolean))];
  const summary: SendSummary = { total: unique.length, sent: 0, failed: 0, dead: 0, fatal: false, errors: [] };
  const size = Math.max(1, opts.concurrency ?? 5);
  for (let i = 0; i < unique.length && !summary.fatal; i += size) {
    const results = await Promise.all(unique.slice(i, i + size).map((t) => sendFcm(build(t), { store: opts.store })));
    for (const r of results) {
      if (r.ok) {
        summary.sent++;
        continue;
      }
      summary.failed++;
      if (r.deadToken) summary.dead++;
      if (r.fatal) summary.fatal = true;
      if (summary.errors.length < 5) summary.errors.push(`FCM ${r.status}: ${r.body.slice(0, 160)}`);
    }
  }
  if (summary.fatal) console.error("[fcm] auth/config failure; stopped sending:", summary.errors[0]);
  return summary;
}
