/**
 * notify-find-lost: tell the club about a new Find & Lost post (in-app row +
 * push to players with push and "Announcements" on).
 *
 * Deployed with verify_jwt = false (config.toml), so the caller is checked
 * here: a signed-in player, and only for their own post. Title, type and
 * author come from find_lost_posts, never from the request. Each post is
 * announced once, and only within a day of being posted.
 *
 * Body: { post_id }. An older app sends { type, title, author_name, author_id }
 * without an id: then the caller's newest post of the last 10 minutes is used
 * (their identity comes from the token, not author_id).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { getNotificationTargets } from "../_shared/notifications.ts";
import { buildPushMessage, sendToTokens } from "../_shared/fcm.ts";
import { ANDROID_CHANNELS } from "../_shared/channels.ts";
import { callerPlayerIds, claimCooldown, getCaller } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_POST_AGE_MS = 24 * 60 * 60 * 1000;
const LEGACY_LOOKBACK_MS = 10 * 60 * 1000;
/** Once per post: longer than MAX_POST_AGE_MS, so a post is never announced twice. */
const ONCE_SECONDS = 7 * 24 * 60 * 60;

interface Post {
  id: string;
  type: string;
  title: string;
  author_id: string;
  created_at: string;
  resolved: boolean | null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const caller = await getCaller(req);
    if (!caller) return json({ error: "Sign in required" }, 401);

    const body = (await req.json().catch(() => ({}))) as { post_id?: unknown; title?: unknown };
    const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
    const me = await callerPlayerIds(caller, supabase);

    let post: Post | null = null;
    if (typeof body.post_id === "string") {
      if (!UUID_RE.test(body.post_id)) return json({ error: "post_id must be a post id" }, 400);
      const { data, error } = await supabase
        .from("find_lost_posts")
        .select("id, type, title, author_id, created_at, resolved")
        .eq("id", body.post_id)
        .maybeSingle();
      if (error) throw new Error(`post lookup failed: ${error.message}`);
      post = data as Post | null;
    } else {
      // Older app: no id. Take the caller's own newest post of the last few minutes.
      let q = supabase
        .from("find_lost_posts")
        .select("id, type, title, author_id, created_at, resolved")
        .in("author_id", me.ids)
        .gte("created_at", new Date(Date.now() - LEGACY_LOOKBACK_MS).toISOString())
        .order("created_at", { ascending: false })
        .limit(1);
      if (typeof body.title === "string" && body.title.trim()) q = q.eq("title", body.title.trim());
      const { data, error } = await q;
      if (error) throw new Error(`post lookup failed: ${error.message}`);
      post = ((data ?? [])[0] as Post | undefined) ?? null;
    }

    if (!post) return json({ error: "Post not found" }, 404);
    if (!me.ids.includes(post.author_id)) return json({ error: "You can only announce your own post" }, 403);
    if (post.resolved) return json({ sent: 0, reason: "resolved" });
    if (Date.now() - Date.parse(post.created_at) > MAX_POST_AGE_MS) return json({ sent: 0, reason: "too_old" });
    if (!(await claimCooldown(supabase, `find-lost:${post.id}`, ONCE_SECONDS))) {
      return json({ sent: 0, reason: "already_announced" });
    }

    const { data: author } = await supabase.from("players").select("full_name").eq("id", post.author_id).maybeSingle();
    const authorName = (author?.full_name ?? me.name ?? "").trim() || "A member";
    const isLost = post.type === "lost";
    const notifTitle = isLost ? "🔍 Item Lost" : "✅ Item Found";
    const notifBody = `${authorName} posted a ${isLost ? "lost" : "found"} item: ${post.title}`;

    // Everyone but the author's own player rows.
    const { data: everyone, error: playersErr } = await supabase.from("players").select("id");
    if (playersErr) throw new Error(`players lookup failed: ${playersErr.message}`);
    const recipients = (everyone ?? []).map((p: { id: string }) => p.id).filter((id) => !me.ids.includes(id));

    if (recipients.length > 0) {
      const { error: notifErr } = await supabase.from("notifications").insert(
        recipients.map((userId) => ({
          user_id: userId,
          title: notifTitle,
          message: notifBody,
          type: "find_lost",
          link: "/hub?tab=lost-found",
        })),
      );
      if (notifErr) console.error("[notify-find-lost] in-app insert failed:", notifErr.message);
    }

    // Push: master push switch + "Announcements" (club notices).
    const { pushTokens } = await getNotificationTargets(supabase, recipients, "pref_notify_whistle");
    if (pushTokens.length === 0) return json({ sent: 0, reason: "no_tokens" });

    const summary = await sendToTokens(
      pushTokens.map((t) => t.token),
      (token) =>
        buildPushMessage({
          token,
          title: notifTitle,
          body: notifBody,
          channel: ANDROID_CHANNELS.news,
          data: { action: "view_find_lost", type: "find_lost_post" },
        }),
      { store: supabase, concurrency: 10 },
    );

    console.log(`[notify-find-lost] post=${post.id} sent=${summary.sent} dead=${summary.dead}`);
    return json({ sent: summary.sent });
  } catch (err) {
    console.error("[notify-find-lost] Error:", err);
    return json({ error: (err as Error)?.message ?? String(err) }, 500);
  }
});
