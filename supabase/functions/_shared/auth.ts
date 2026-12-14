/**
 * Who is calling an edge function, checked from the Authorization header.
 *
 * Every function deployed with --no-verify-jwt (or that does more than any
 * signed-in user may) verifies the caller here. Role checks run the database
 * helpers AS THE CALLER (a client carrying their JWT), so the edge functions
 * and RLS share one rule: is_admin_or_master(), is_tournament_manager(t_id).
 * The service-role client can't be used for those: they return true for it.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

/** Structural client type, so callers on any supabase-js version type-check. */
// deno-lint-ignore no-explicit-any
type AnyClient = { from: (table: string) => any };

export interface Caller {
  /** auth.users id. */
  id: string;
  email: string | null;
  /** The caller's access token, for role checks run as them. */
  jwt: string;
}

/** The bearer token of the request ("" when there is none). */
export function bearerToken(req: Request): string {
  return (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
}

function asCaller(jwt: string) {
  return createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * The signed-in user behind the request, or null (no token, the anon key, an
 * expired or forged token).
 */
export async function getCaller(req: Request): Promise<Caller | null> {
  const jwt = bearerToken(req);
  if (!jwt || jwt === ANON_KEY) return null;
  try {
    const { data, error } = await asCaller(jwt).auth.getUser(jwt);
    if (error || !data?.user) return null;
    return { id: data.user.id, email: data.user.email ?? null, jwt };
  } catch (e) {
    console.error("[auth] getUser failed", e);
    return null;
  }
}

async function rpcAsCaller(caller: Caller, fn: string, args?: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await asCaller(caller.jwt).rpc(fn, args ?? {});
  if (error) {
    console.error(`[auth] ${fn} failed`, error);
    return false;
  }
  return data === true;
}

/** Site admin (players.role admin/master_admin, same rule as RLS). */
export function isAdmin(caller: Caller): Promise<boolean> {
  return rpcAsCaller(caller, "is_admin_or_master");
}

/** Admin, the tournament's owner, or one of its ORGANIZER officials. */
export function managesTournament(caller: Caller, tournamentId: string): Promise<boolean> {
  return rpcAsCaller(caller, "is_tournament_manager", { t_id: tournamentId });
}

/**
 * The caller's player ids: their auth id plus any player row registered under
 * their email (a player added by an organiser can have a different id).
 */
export async function callerPlayerIds(caller: Caller, admin: AnyClient): Promise<{ ids: string[]; name: string | null }> {
  const ids = new Set<string>([caller.id]);
  let name: string | null = null;
  const { data: own } = await admin.from("players").select("id, full_name").eq("id", caller.id).maybeSingle();
  if (own) name = own.full_name ?? null;
  // ilike without wildcards: "_" and "%" in an address must match literally.
  const email = (caller.email ?? "").toLowerCase().replace(/[\\%_]/g, (c: string) => `\\${c}`);
  if (email && !/[,()]/.test(email)) {
    const { data: byEmail } = await admin
      .from("players")
      .select("id, full_name")
      .or(`email.ilike.${email},iisc_email.ilike.${email}`);
    for (const p of byEmail ?? []) {
      ids.add(p.id);
      name = name ?? p.full_name ?? null;
    }
  }
  return { ids: [...ids], name };
}

/**
 * Per-key cooldown (table edge_function_cooldowns, migration
 * 20261214130000_edge_function_hardening). True when this call may go ahead,
 * false while the key is still cooling down. On a database error it answers
 * `failOpen` (default false: refuse).
 */
export async function claimCooldown(
  admin: { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> },
  key: string,
  seconds: number,
  opts: { failOpen?: boolean } = {},
): Promise<boolean> {
  const { data, error } = await admin.rpc("claim_edge_cooldown", { p_key: key, p_seconds: seconds });
  if (error) {
    console.error(`[auth] claim_edge_cooldown(${key}) failed`, error);
    return opts.failOpen ?? false;
  }
  return data === true;
}

/** Let a cooldown go early (the call it guarded reached nobody). */
export async function releaseCooldown(admin: AnyClient, key: string): Promise<void> {
  const { error } = await admin.from("edge_function_cooldowns").delete().eq("key", key);
  if (error) console.error(`[auth] release cooldown ${key} failed`, error);
}
