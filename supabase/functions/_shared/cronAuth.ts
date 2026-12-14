/**
 * Gate for scheduled (pg_cron) edge functions.
 *
 * The anon key ships in the app bundle, so "has a valid JWT" proves nothing.
 * A scheduled run is accepted when the request carries
 *   - header `x-cron-secret` equal to the CRON_SECRET function secret
 *     (pg_cron sends it from Vault secret `cron_secret`, migration
 *     20261214130000_edge_function_hardening), or
 *   - `Authorization: Bearer <service-role key>` (manual runs from a trusted shell).
 * Some functions also let a signed-in site admin run them (admin buttons).
 *
 * ROLLOUT SAFETY: while CRON_SECRET is NOT set in the function env, every
 * request is still accepted (with a warning in the logs), so nothing breaks
 * between deploying the functions and setting the secret. Once CRON_SECRET is
 * set, unauthenticated calls get 401. Functions that never had a cron job
 * (verify-db-backups) pass `allowUnconfigured: false` and are closed at once.
 */
import { getCaller, isAdmin } from "./auth.ts";

export type CronAuthVia = "cron_secret" | "service_role" | "admin" | "unconfigured";

/** Length-independent comparison, so timing doesn't leak the secret. */
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0 && x.length > 0;
}

/** Cron secret or service-role bearer present and correct. */
export function hasCronCredentials(req: Request): CronAuthVia | null {
  const secret = Deno.env.get("CRON_SECRET") ?? "";
  const header = req.headers.get("x-cron-secret") ?? "";
  if (secret && header && safeEqual(header, secret)) return "cron_secret";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (serviceKey && bearer && safeEqual(bearer, serviceKey)) return "service_role";
  return null;
}

export interface CronAuthOptions {
  /** Function name for log lines. */
  name: string;
  /** Also accept a signed-in site admin (is_admin_or_master()). */
  allowAdmin?: boolean;
  /** Accept anyone while CRON_SECRET is unset (default true; see ROLLOUT SAFETY). */
  allowUnconfigured?: boolean;
}

/**
 * How the request is allowed, or null when it must be refused (answer 401
 * with cronUnauthorized()).
 */
export async function authorizeScheduled(req: Request, opts: CronAuthOptions): Promise<CronAuthVia | null> {
  const via = hasCronCredentials(req);
  if (via) return via;
  if (opts.allowAdmin) {
    const caller = await getCaller(req);
    if (caller && (await isAdmin(caller))) return "admin";
  }
  if (!Deno.env.get("CRON_SECRET") && opts.allowUnconfigured !== false) {
    console.warn(
      `[${opts.name}] CRON_SECRET is not set: accepting an unauthenticated call. ` +
        "Set the CRON_SECRET function secret and the Vault secret 'cron_secret' to close this.",
    );
    return "unconfigured";
  }
  return null;
}

export function cronUnauthorized(headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
