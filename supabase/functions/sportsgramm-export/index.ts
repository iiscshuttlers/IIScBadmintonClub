// ─────────────────────────────────────────────────────────────────────────────
// sportsgramm-export
//
// Read-only feed for SportsGramm (sportsgramm.pages.dev), for players who chose
// to link their IISc Shuttlers profile there. This function never writes to the
// club's database.
//
//   POST { action: "find", email }          → { player: { ref, name } | null }
//   POST { action: "code", email, code }    → { ok: true }   emails the code if the address is a member's
//   POST { action: "sync", refs, have }     → { players, gone, tours }
//
// Only SportsGramm's server can call it: every request is signed (ECDSA P-256)
// with a key that server made for itself; the public half is read from it over
// HTTPS. The anon key in the app proves nothing here. Drafts and trashed
// tournaments are left out (the service role bypasses RLS, so that's explicit).
//
// Deploy: supabase functions deploy sportsgramm-export
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { createTransporter, mailFrom } from "../_shared/mailer.ts";
import { fixture, hashOf, isEmail, isUuid, type MatchRow, type Names, result, type StandingRow, tourPage, type TourRow, verify } from "./build.ts";

const SPORTSGRAMM = "https://pgtuecziprlmnjlrysti.supabase.co/functions/v1/shuttlers-sync";
// SportsGramm's public (anon) key: it ships in that website, and only gets the call past its gateway.
const SPORTSGRAMM_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBndHVlY3ppcHJsbW5qbHJ5c3RpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgwMjY4NjgsImV4cCI6MjExMzYwMjg2OH0.r_HIjf1tJZ2t1pCB6hSA276lspvVwca26h36fKSFdLI";
const M_COLS = "id, tournament_id, category, match_code, match_number, round, round_name, player1_id, player2_id, player3_id, player4_id, team1_label, team2_label, court_number, scheduled_at, ended_at, created_at, status, score, sets_history, winner_side, winner_id, tie_id, rubber_label";
const T_COLS = "id, name, status, start_date, end_date, venue, show_brackets";
const MAX_REFS = 25;

const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

let key: { jwk: JsonWebKey; at: number } | null = null;
async function publicKey(fresh = false) {
  if (!key || (fresh && Date.now() - key.at > 60_000)) {
    const r = await fetch(SPORTSGRAMM, { headers: { Authorization: `Bearer ${SPORTSGRAMM_ANON}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error("SportsGramm key unavailable");
    key = { jwk: (await r.json()).key, at: Date.now() };
  }
  return key.jwk;
}

// deno-lint-ignore no-explicit-any
async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: any; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 10; i++) {
    const { data, error } = await q(i * 1000, i * 1000 + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/** The one live member with this address (login email first, then IISc email). */
async function findMember(email: string) {
  for (const col of ["email", "iisc_email"] as const) {
    const { data, error } = await db.from("players").select("id, full_name, email, iisc_email")
      .ilike(col, email.replace(/[\\%_]/g, "\\$&")).eq("is_guest", false).is("deleted_at", null).limit(5);
    if (error) throw error;
    const hit = (data ?? []).filter((p) => (p[col] ?? "").trim().toLowerCase() === email);
    if (hit.length === 1) return { ref: hit[0].id as string, name: hit[0].full_name as string };
    if (hit.length > 1) return null;
  }
  return null;
}

async function sendCode(email: string, code: string) {
  if (!(await findMember(email))) return;
  const t = createTransporter("sportsgramm-export");
  if (!t) return;
  await t.sendMail({ from: mailFrom(), to: email, subject: `${code} is your code to link SportsGramm`,
    text: `Your code is ${code}\n\nEnter it in SportsGramm to link your IISc Shuttlers profile. It works for 10 minutes.\n\nOnce linked, SportsGramm copies your results, ratings, upcoming matches and the draws of tournaments you play in. You can unlink there at any time.\n\nDidn't ask for this? Ignore this email and nothing will be linked. Don't share the code with anyone.` });
}

async function namesFor(ms: MatchRow[]): Promise<Names> {
  const ids = [...new Set(ms.flatMap((m) => [m.player1_id, m.player2_id, m.player3_id, m.player4_id]).filter((x): x is string => !!x))];
  const names: Names = new Map();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await db.from("players").select("id, full_name, deleted_at").in("id", ids.slice(i, i + 150));
    if (error) throw error;
    for (const p of data ?? []) names.set(p.id, p.deleted_at ? "Former member" : p.full_name);
  }
  return names;
}

async function sync(refs: string[], have: Record<string, string>) {
  const { data: ps, error } = await db.from("players").select("id, full_name, elo_rating, singles_elo, doubles_elo, mixed_elo").in("id", refs).eq("is_guest", false).is("deleted_at", null);
  if (error) throw error;
  const live = (ps ?? []).map((p) => p.id as string);
  const mine = new Map<string, MatchRow & { tournaments: TourRow }>();
  for (const ref of live) {
    const rows = await all<MatchRow & { tournaments: TourRow }>((a, b) => db.from("tournament_matches").select(`${M_COLS}, tournaments!inner(${T_COLS})`)
      .or(`player1_id.eq.${ref},player2_id.eq.${ref},player3_id.eq.${ref},player4_id.eq.${ref}`)
      .not("tournaments.status", "in", "(draft,deleted)").in("status", ["completed", "walkover", "scheduled", "in_progress"])
      .order("created_at", { ascending: false }).order("id").range(a, b));
    for (const m of rows) mine.set(m.id, m);
  }
  const names = await namesFor([...mine.values()]);
  const has = (m: MatchRow, r: string) => [m.player1_id, m.player2_id, m.player3_id, m.player4_id].includes(r);
  const players = (ps ?? []).map((p) => {
    const rows = [...mine.values()].filter((m) => has(m, p.id));
    const matches = rows.map((m) => result(m, m.tournaments, names)).filter((x) => !!x);
    const upcoming = rows.map((m) => fixture(m, m.tournaments, names)).filter((x) => !!x)
      .sort((a, b) => (a!.at ?? "9").localeCompare(b!.at ?? "9")).slice(0, 20);
    return { ref: p.id, name: p.full_name, ratings: { singles: p.singles_elo, doubles: p.doubles_elo, mixed: p.mixed_elo },
      matches, upcoming, tours: [...new Set(rows.filter((m) => m.tournaments.show_brackets !== false).map((m) => m.tournament_id))] };
  });

  // Tournament pages: only ones SportsGramm doesn't have, or that changed. Long-finished ones it has are skipped unread.
  const byId = new Map([...mine.values()].map((m) => [m.tournament_id, m.tournaments])), tours: unknown[] = [];
  const old = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  let sent = 0;
  for (const id of new Set(players.flatMap((p) => p.tours))) {
    const t = byId.get(id)!;
    if (have[id] && (t.end_date ?? t.start_date ?? "9") < old) continue;
    if (sent >= 12) break;   // the rest come with the next sync
    const [ms, st] = await Promise.all([
      all<MatchRow>((a, b) => db.from("tournament_matches").select(M_COLS).eq("tournament_id", id).order("round").order("match_number").order("id").range(a, b)),
      db.from("tournament_team_standings").select("team_name, pool, played, won, drawn, lost, tie_points, rubbers_diff").eq("tournament_id", id),
    ]);
    if (st.error) throw st.error;
    const data = tourPage(t, ms, (st.data ?? []) as StandingRow[], await namesFor(ms)), hash = await hashOf(data);
    if (have[id] !== hash) { tours.push({ id, hash, data }); sent++; }
  }
  return { players, gone: refs.filter((r) => !live.includes(r)), tours };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.text();
    if (body.length > 200_000) return json({ error: "Too large" }, 413);
    const ts = req.headers.get("x-sg-ts"), sig = req.headers.get("x-sg-sig");
    if (!ts || !sig) return json({ error: "Unauthorized" }, 401);
    if (!(await verify(await publicKey(), ts, sig, body)) && !(await verify(await publicKey(true), ts, sig, body))) return json({ error: "Unauthorized" }, 401);
    const b = JSON.parse(body);
    if (b.action === "find" && isEmail(b.email)) return json({ player: await findMember(b.email) });
    if (b.action === "code" && isEmail(b.email) && /^\d{6}$/.test(b.code)) {
      // Answer at once either way, so the reply doesn't tell who is a member.
      const job = sendCode(b.email, b.code).catch((e) => console.error("[sportsgramm-export] code email failed:", e instanceof Error ? e.message : e));
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime; if (rt?.waitUntil) rt.waitUntil(job); else await job;
      return json({ ok: true });
    }
    if (b.action === "sync" && Array.isArray(b.refs) && b.refs.length <= MAX_REFS && b.refs.every(isUuid)) return json(await sync(b.refs, b.have ?? {}));
    return json({ error: "Bad request" }, 400);
  } catch (e) {
    console.error("[sportsgramm-export]", e instanceof Error ? e.message : e);
    return json({ error: "Export failed" }, 500);
  }
});
