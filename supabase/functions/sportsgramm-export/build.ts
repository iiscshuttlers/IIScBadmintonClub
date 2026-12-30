// Shapes club rows into what SportsGramm receives. Pure: no network, no database (build.test.ts).
// Only names, results, ratings and public draw details leave the club: never emails, phones or IDs of any other kind.

export interface MatchRow {
  id: string; tournament_id: string; category: string; match_code: string; match_number: number; round: number; round_name: string | null;
  player1_id: string | null; player2_id: string | null; player3_id: string | null; player4_id: string | null;
  team1_label: string | null; team2_label: string | null; court_number: string | null; scheduled_at: string | null;
  ended_at: string | null; created_at: string | null; status: string; score: string | null; sets_history: string[] | null;
  winner_side: number | null; winner_id: string | null; tie_id: string | null; rubber_label: string | null;
}
export interface TourRow { id: string; name: string; status: string; start_date: string | null; end_date: string | null; venue: string | null; show_brackets: boolean | null }
export interface StandingRow { team_name: string | null; pool: string | null; played: number | null; won: number | null; drawn: number | null; lost: number | null; tie_points: number | null; rubbers_diff: number | null }
export type Names = Map<string, string>;
export interface Person { r: string | null; n: string }

export const isEmail = (s: unknown): s is string => typeof s === "string" && s.length <= 254 && /^[a-z0-9.!#$&'+/=?^_{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s);
export const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);

const bye = (l: string | null) => (l ?? "").trim().toUpperCase() === "BYE";
export const isBye = (m: MatchRow) => bye(m.team1_label) || bye(m.team2_label);

export function side(m: MatchRow, s: 1 | 2, names: Names): Person[] {
  const ids = (s === 1 ? [m.player1_id, m.player3_id] : [m.player2_id, m.player4_id]).filter((x): x is string => !!x);
  if (ids.length) return ids.map((r) => ({ r, n: names.get(r) ?? "Player" }));
  const label = (s === 1 ? m.team1_label : m.team2_label)?.trim();
  return label && !bye(label) ? [{ r: null, n: label }] : [];
}
/** 1 or 2: winner_side decides, winner_id is the fallback (client/src/lib/matchResult.ts). */
export function winner(m: MatchRow): 1 | 2 | null {
  if (m.winner_side === 1 || m.winner_side === 2) return m.winner_side;
  if (!m.winner_id) return null;
  if (m.winner_id === m.player1_id || m.winner_id === m.player3_id) return 1;
  if (m.winner_id === m.player2_id || m.winner_id === m.player4_id) return 2;
  return null;
}
/** Game scores as pairs, from sets_history ("21-15", en dashes allowed) or the score text. */
export function games(m: MatchRow): [number, number][] {
  const from = (list: string[]) => list.map((g) => /^\s*(\d{1,2})\s*[-–]\s*(\d{1,2})\s*$/.exec(g)).filter((x) => !!x).map((x) => [+x![1], +x![2]] as [number, number]);
  const sets = from(m.sets_history ?? []);
  return (sets.length ? sets : from((m.score ?? "").split(/[,;|]/))).slice(0, 7);
}

/** A finished match, or null when it isn't a real result (a bye, no winner, a side missing). */
export function result(m: MatchRow, t: TourRow, names: Names) {
  const w = winner(m), a = side(m, 1, names), b = side(m, 2, names);
  if (!["completed", "walkover"].includes(m.status) || !w || !a.length || !b.length || isBye(m)) return null;
  return { id: m.id, sides: [a, b], winner: w - 1, games: games(m), wo: m.status === "walkover",
    at: m.ended_at ?? m.scheduled_at ?? m.created_at, tour: t.id, tname: t.name, cat: m.category, round: m.round_name ?? "" };
}
/** A match still to play, or null. Players in team ties appear only once officials reveal the line-up. */
export function fixture(m: MatchRow, t: TourRow, names: Names) {
  if (!["scheduled", "in_progress"].includes(m.status) || isBye(m)) return null;
  return { id: m.id, sides: [side(m, 1, names), side(m, 2, names)], at: m.scheduled_at, live: m.status === "in_progress",
    court: m.court_number ?? "", tour: t.id, tname: t.name, cat: m.category, round: m.round_name ?? "" };
}

/** A tournament page: every category's rounds in order, plus team standings when it has them. Names only, no player IDs. */
export function tourPage(t: TourRow, ms: MatchRow[], standings: StandingRow[], names: Names) {
  const cats = new Map<string, Map<string, { n: string; r: number; m: unknown[] }>>();
  const label = (m: MatchRow, s: 1 | 2) => (s === 1 ? m.team1_label : m.team2_label)?.trim() || side(m, s, names).map((p) => p.n).join(" & ");
  for (const m of [...ms].sort((x, y) => x.round - y.round || x.match_number - y.match_number)) {
    if (m.status === "cancelled") continue;
    const rounds = cats.get(m.category) ?? new Map(); cats.set(m.category, rounds);
    const key = `${m.round}|${m.round_name ?? ""}`, r = rounds.get(key) ?? { n: m.round_name || `Round ${m.round}`, r: m.round, m: [] };
    rounds.set(key, r);
    const w = ["completed", "walkover"].includes(m.status) ? winner(m) : null;
    r.m.push({ id: m.id, a: label(m, 1), b: label(m, 2), w: w ? w - 1 : null, g: games(m).map((g) => g.join("–")).join(", "), wo: m.status === "walkover", live: m.status === "in_progress", at: m.scheduled_at, ct: m.court_number ?? "" });
  }
  return { id: t.id, name: t.name, start: t.start_date, end: t.end_date, venue: t.venue ?? "", status: t.status,
    cats: [...cats].map(([k, rounds]) => ({ k, rounds: [...rounds.values()] })),
    table: [...standings].sort((a, b) => (a.pool ?? "").localeCompare(b.pool ?? "") || (b.tie_points ?? 0) - (a.tie_points ?? 0) || (b.rubbers_diff ?? 0) - (a.rubbers_diff ?? 0))
      .map((s) => ({ n: s.team_name ?? "", pool: s.pool ?? "", p: s.played ?? 0, w: s.won ?? 0, d: s.drawn ?? 0, l: s.lost ?? 0, pts: s.tie_points ?? 0 })) };
}

export async function hashOf(o: unknown) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(o))));
  return [...h.slice(0, 10)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
/** The request really comes from SportsGramm's server and was made in the last five minutes. */
export async function verify(key: JsonWebKey, ts: string | null, sig: string | null, body: string, now = Date.now()) {
  if (!ts || !sig || !/^\d{13}$/.test(ts) || Math.abs(now - +ts) > 300_000) return false;
  try {
    const k = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: key.x, y: key.y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, unb64u(sig), new TextEncoder().encode(`shuttlers-export.${ts}.${body}`));
  } catch { return false; }
}
