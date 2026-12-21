/**
 * Smart Notification Batching (#56)
 * Collects queued notifications from the `notification_queue` table,
 * groups them per player into one push, then marks them sent. Runs every
 * 2 minutes via pg_cron (invoke-batch-notifications); site admins can also run
 * it from the admin page.
 *
 * Each row carries the in-app path it opens (link; NULL = Home). Writers that
 * already added the bell entry themselves set in_app_sent, so only the other
 * rows get one here: one bell entry per alert, never two.
 *
 * Rows are CLAIMED before sending (sent_at stamped while sent = false), so two
 * overlapping runs never send the same row; a claim older than 10 minutes (a
 * crashed run) can be taken again. A player's rows are marked sent only when
 * the in-app row or at least one push reached them; otherwise the claim is
 * dropped and the next run retries.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.10.0";
import { buildPushMessage, fcmConfigured, sendToTokens } from "../_shared/fcm.ts";
import { ANDROID_CHANNELS } from "../_shared/channels.ts";
import { authorizeScheduled, cronUnauthorized } from "../_shared/cronAuth.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** A claim older than this belongs to a run that died; it may be taken again. */
const STALE_CLAIM_MS = 10 * 60 * 1000;
const BATCH_LIMIT = 500;

interface QueuedRow {
  id: string;
  player_id: string;
  title: string;
  body: string;
  created_at: string;
  link: string | null;
  in_app_sent: boolean | null;
}

/** Only in-app paths ("/tournaments/…"), never another site. */
const safeLink = (link: string | null | undefined): string | null =>
  typeof link === "string" && /^\/(?!\/)/.test(link) && !link.includes("\\") ? link : null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!(await authorizeScheduled(req, { name: "batch-notifications", allowAdmin: true }))) return cronUnauthorized(corsHeaders);

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const claimStamp = new Date().toISOString();
  const staleBefore = new Date(Date.now() - STALE_CLAIM_MS).toISOString();

  // Candidates: unsent, and unclaimed (or claimed by a run that died).
  const { data: candidates, error } = await supabase
    .from("notification_queue")
    .select("id")
    .eq("sent", false)
    .or(`sent_at.is.null,sent_at.lt.${staleBefore}`)
    .order("created_at", { ascending: true })
    .limit(BATCH_LIMIT);
  if (error) return json({ error: error.message }, 500);
  if (!candidates || candidates.length === 0) return json({ sent: 0, message: "No queued notifications" });

  // Claim: the same filter again inside one UPDATE, so a concurrent run that
  // already stamped a row makes this run skip it.
  const { data: claimedRows, error: claimErr } = await supabase
    .from("notification_queue")
    .update({ sent_at: claimStamp })
    .in("id", candidates.map((c: { id: string }) => c.id))
    .eq("sent", false)
    .or(`sent_at.is.null,sent_at.lt.${staleBefore}`)
    .select("id, player_id, title, body, created_at, link, in_app_sent");
  if (claimErr) return json({ error: claimErr.message }, 500);
  const queued = ((claimedRows ?? []) as QueuedRow[]).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (queued.length === 0) return json({ sent: 0, message: "Another run is handling the queue" });

  // Group by player_id (the auth UUID).
  const byPlayer = new Map<string, QueuedRow[]>();
  for (const n of queued) {
    if (!n.player_id) continue;
    byPlayer.set(n.player_id, [...(byPlayer.get(n.player_id) ?? []), n]);
  }

  const canPush = fcmConfigured();
  let sentCount = 0;
  let staleRemoved = 0;
  const doneIds: string[] = [];
  const retryIds: string[] = [];
  // Rows without a player can never be delivered: close them.
  for (const n of queued) if (!n.player_id) doneIds.push(n.id);

  for (const [playerId, notifs] of byPlayer) {
    const title = notifs.length === 1 ? notifs[0].title : `${notifs.length} new notifications`;
    const body = notifs.length === 1 ? notifs[0].body : notifs.map((n) => `• ${n.title}`).slice(0, 5).join("\n");
    // One alert opens its own page; several open their shared page, else Home.
    const links = [...new Set(notifs.map((n) => safeLink(n.link)))];
    const pushLink = links.length === 1 ? links[0] : null;

    // Bell entries, one per alert, only where the writer didn't add one.
    const needBell = notifs.filter((n) => !n.in_app_sent);
    let inAppErr: { message: string } | null = null;
    if (needBell.length > 0) {
      const { error } = await supabase.from("notifications").insert(
        needBell.map((n) => ({
          user_id: playerId,
          title: n.title,
          message: n.body,
          type: "notification",
          link: safeLink(n.link) ?? "/",
        })),
      );
      inAppErr = error;
      if (error) console.error(`[batch-notifications] in-app to ${playerId} failed:`, error.message);
    }

    let pushed = false;
    if (canPush) {
      const { data: tokens, error: tokErr } = await supabase.from("user_push_tokens").select("token").eq("user_id", playerId);
      if (tokErr) console.error(`[batch-notifications] tokens for ${playerId} failed:`, tokErr.message);
      const summary = await sendToTokens(
        (tokens ?? []).map((t: { token: string }) => t.token),
        (token) =>
          buildPushMessage({
            token,
            title,
            body,
            channel: ANDROID_CHANNELS.news,
            data: { type: "notification", ...(pushLink ? { link: pushLink } : {}) },
          }),
        { store: supabase },
      );
      sentCount += summary.sent;
      staleRemoved += summary.dead;
      pushed = summary.sent > 0;
    }

    const ids = notifs.map((n) => n.id);
    if (!inAppErr || pushed) doneIds.push(...ids);
    else retryIds.push(...ids);
  }

  if (doneIds.length > 0) {
    const { error: doneErr } = await supabase
      .from("notification_queue")
      .update({ sent: true, sent_at: new Date().toISOString() })
      .in("id", doneIds);
    if (doneErr) console.error("[batch-notifications] could not mark rows sent:", doneErr.message);
  }
  if (retryIds.length > 0) {
    // Nothing reached these players: drop the claim so the next run retries.
    await supabase.from("notification_queue").update({ sent_at: null }).in("id", retryIds).eq("sent", false);
  }

  await supabase.from("admin_logs").insert({
    admin_email: "system:batch-notifications",
    action: "batch_notifications_sent",
    details: { sent: sentCount, players: byPlayer.size, stale_removed: staleRemoved, retry: retryIds.length },
  });

  return json({ sent: sentCount, players: byPlayer.size, stale_removed: staleRemoved, retry: retryIds.length });
});
