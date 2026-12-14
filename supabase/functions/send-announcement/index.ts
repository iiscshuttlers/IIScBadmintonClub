/**
 * send-announcement: an admin's announcement to every player: in-app row for
 * everyone, push to those with push and "Announcements" on.
 *
 * Site admins only (is_admin_or_master(), checked as the caller). The
 * admin_logs entry names the admin from their token; a caller-supplied
 * admin_email is ignored.
 *
 * Body: { title, body, data_type?: "announcement" | "app_update", data_action? }
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { getNotificationTargets } from "../_shared/notifications.ts";
import { buildPushMessage, sendToTokens } from "../_shared/fcm.ts";
import { ANDROID_CHANNELS } from "../_shared/channels.ts";
import { getCaller, isAdmin } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, cache-control, pragma, expires",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const DATA_TYPES = new Set(["announcement", "app_update"]);
/** Deep-link action names are short snake_case words. */
const ACTION_RE = /^[a-z_]{1,40}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const caller = await getCaller(req);
    if (!caller) return json({ error: "Sign in required" }, 401);
    if (!(await isAdmin(caller))) return json({ error: "Only site admins can send announcements" }, 403);

    const { title, body, data_type, data_action } = (await req.json().catch(() => ({}))) as {
      title?: string;
      body?: string;
      data_type?: string;
      data_action?: string;
    };
    if (typeof title !== "string" || typeof body !== "string" || !title.trim() || !body.trim()) {
      return json({ error: "title and body required" }, 400);
    }
    const type = data_type && DATA_TYPES.has(data_type) ? data_type : "announcement";
    const action = data_action && ACTION_RE.test(data_action) ? data_action : "view_announcements";

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    // In-app notifications for ALL players (regardless of push token status)
    const { data: allUsers, error: usersErr } = await supabase.from("players").select("id");
    if (usersErr) throw new Error(`Failed to fetch players: ${usersErr.message}`);
    const allUserIds = (allUsers ?? []).map((u: { id: string }) => u.id);

    if (allUserIds.length > 0) {
      const { error: notifErr } = await supabase.from("notifications").insert(
        allUserIds.map((id) => ({
          user_id: id,
          title: `📢 ${title}`,
          message: body,
          type,
          link: type === "app_update" ? "https://play.google.com/store/apps/details?id=shuttlers.iisc.com" : "/club?tab=news",
        })),
      );
      if (notifErr) throw new Error(`Failed to insert notifications: ${notifErr.message}`);
    }
    console.log(`[send-announcement] in-app rows for ${allUserIds.length} players`);

    // Push only to players with push on and the "Announcements" switch on (pref_notify_whistle).
    const { pushTokens } = await getNotificationTargets(supabase, allUserIds, "pref_notify_whistle");
    if (pushTokens.length === 0) {
      return json({ message: "Announcement sent (in-app only, no push tokens registered)", sent: 0, failed: 0, total: 0 });
    }

    const summary = await sendToTokens(
      pushTokens.map((t) => t.token),
      (token) =>
        buildPushMessage({
          token,
          title: `📢 ${title}`,
          body,
          channel: ANDROID_CHANNELS.news,
          data: { type, action },
        }),
      { store: supabase, concurrency: 10 },
    );

    await supabase.from("admin_logs").insert({
      admin_email: caller.email ?? `user:${caller.id}`,
      action: "announcement_push_sent",
      details: `"${title}" → ${summary.sent} sent, ${summary.failed} failed. Errors: ${summary.errors.slice(0, 3).join(" | ")}`,
    });

    return json({ sent: summary.sent, failed: summary.failed, total: summary.total, errors: summary.errors });
  } catch (err) {
    console.error("[send-announcement] Error:", err);
    return json({ error: (err as Error)?.message ?? String(err) }, 500);
  }
});
