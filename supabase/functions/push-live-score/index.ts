/**
 * push-live-score: push a tournament match's score to every player with push
 * and "Announcements" on (the umpire app calls it after saving a result).
 *
 * Only someone who may umpire the match (can_umpire_match: its umpire, the
 * tournament's UMPIRE/REFEREE officials, admins) can call it, and the text is
 * built here: a caller can't push their own words. A match in play uses its
 * live state (site_data "live_matches", written only by the match's scorer
 * through upsert_live_match_by_id); a finished one its result row. Draft and
 * trashed tournaments are never pushed. At most one live push and one result
 * push per match per 2 minutes.
 *
 * Body: { match_id } (an old client's `message` / `title` are ignored).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { getNotificationTargets } from "../_shared/notifications.ts";
import { buildPushMessage, sendToTokens } from "../_shared/fcm.ts";
import { ANDROID_CHANNELS } from "../_shared/channels.ts";
import { friendlySlotLabel } from "../_shared/slotLabel.ts";
import { claimCooldown, getCaller } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, cache-control, pragma, expires",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COOLDOWN_SECONDS = 120;
const HIDDEN_STATUSES = new Set(["draft", "deleted"]);
const FINISHED = new Set(["completed", "walkover"]);

interface LiveSide {
  p1Name?: string;
  p2Name?: string;
  teamName?: string;
  score?: number;
}

function sideName(side: LiveSide | undefined, fallback: string): string {
  if (!side) return fallback;
  if (side.teamName?.trim()) return side.teamName.trim();
  const names = [side.p1Name, side.p2Name].map((n) => (n ?? "").trim()).filter(Boolean);
  return names.length ? names.join(" & ") : fallback;
}

/** "A vs B | Sets: 21-15 | Game: 11-8" from the scorer's live state, or null. */
// deno-lint-ignore no-explicit-any
function liveText(state: any, fallbackVs: [string, string]): string | null {
  if (!state || typeof state !== "object" || !state.t1 || !state.t2) return null;
  const sets = Array.isArray(state.setsHistory) && state.setsHistory.length > 0
    ? state.setsHistory.map((x: unknown) => String(x)).join(", ")
    : "Set 1";
  const s1 = Number.isFinite(Number(state.t1.score)) ? Number(state.t1.score) : 0;
  const s2 = Number.isFinite(Number(state.t2.score)) ? Number(state.t2.score) : 0;
  return `${sideName(state.t1, fallbackVs[0])} vs ${sideName(state.t2, fallbackVs[1])} | Sets: ${sets} | Game: ${s1}-${s2}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const caller = await getCaller(req);
    if (!caller) return json({ error: "Sign in required" }, 401);

    const { match_id } = (await req.json().catch(() => ({}))) as { match_id?: unknown };
    if (typeof match_id !== "string" || !UUID_RE.test(match_id)) return json({ error: "match_id required" }, 400);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    const { data: allowed, error: allowErr } = await supabase.rpc("can_umpire_match", { p_match_id: match_id, p_uid: caller.id });
    if (allowErr) throw new Error(`permission check failed: ${allowErr.message}`);
    if (allowed !== true) return json({ error: "Only this match's officials can push its score" }, 403);

    const { data: m, error: mErr } = await supabase
      .from("tournament_matches")
      .select("id, tournament_id, category, status, score, team1_label, team2_label, player1_id, player2_id, player3_id, player4_id, tournaments(status)")
      .eq("id", match_id)
      .maybeSingle();
    if (mErr) throw new Error(`match lookup failed: ${mErr.message}`);
    if (!m) return json({ error: "Match not found" }, 404);
    // deno-lint-ignore no-explicit-any
    const tStatus = (m as any).tournaments?.status as string | undefined;
    if (!tStatus || HIDDEN_STATUSES.has(tStatus)) {
      return json({ error: "This tournament is a draft or in the trash, so nothing is pushed" }, 409);
    }

    const finished = FINISHED.has(m.status);
    const cooldownKey = `live-score:${match_id}:${finished ? "result" : "live"}`;
    if (!(await claimCooldown(supabase, cooldownKey, COOLDOWN_SECONDS, { failOpen: true }))) {
      return json({ message: "Score was pushed in the last 2 minutes", sent: 0, failed: 0, total: 0, cooldown: true });
    }

    const labels: [string, string] = [friendlySlotLabel(m.team1_label || "Side 1"), friendlySlotLabel(m.team2_label || "Side 2")];
    const score = typeof m.score === "string" && m.score.trim() ? ` — ${m.score.trim()}` : "";
    let text = `${labels[0]} vs ${labels[1]}${score}`;
    if (!finished) {
      const { data: live } = await supabase.from("site_data").select("value").eq("key", "live_matches").maybeSingle();
      // deno-lint-ignore no-explicit-any
      text = liveText((live?.value as any)?.[match_id], labels) ?? text;
    }
    const category = typeof m.category === "string" && m.category.trim() ? m.category.trim() : "";
    const title = finished ? "🏆 Tournament Match Result" : category ? `🏸 ${category} Live Score` : "🏸 Live Match Score";
    const body = finished && category ? `${category} · ${text}` : text;

    const { data: allUsers, error: usersErr } = await supabase.from("players").select("id");
    if (usersErr) throw new Error(`players lookup failed: ${usersErr.message}`);

    // Push only to players with push on and "Announcements" on (live match updates).
    // A result: the match's own players already get a personal push ("You won
    // R1 #5. Next: …") from the queue, so this club-wide one skips them.
    // deno-lint-ignore no-explicit-any
    const mm = m as any;
    const own = new Set(finished ? [mm.player1_id, mm.player2_id, mm.player3_id, mm.player4_id].filter(Boolean) : []);
    const recipients = (allUsers ?? []).map((u: { id: string }) => u.id).filter((id: string) => !own.has(id));
    const { pushTokens } = await getNotificationTargets(supabase, recipients, "pref_notify_whistle");
    if (pushTokens.length === 0) {
      return json({ message: "No push tokens registered", sent: 0, failed: 0, total: 0 });
    }

    const summary = await sendToTokens(
      pushTokens.map((t) => t.token),
      (token) =>
        buildPushMessage({
          token,
          title,
          body,
          channel: ANDROID_CHANNELS.news,
          data: { type: "live_score", action: "view_live_score", match_id, tournament_id: m.tournament_id },
        }),
      { store: supabase, concurrency: 10 },
    );

    return json({ sent: summary.sent, failed: summary.failed, total: summary.total, errors: summary.errors });
  } catch (err) {
    console.error("[push-live-score] Error:", err);
    return json({ error: (err as Error)?.message ?? String(err) }, 500);
  }
});
