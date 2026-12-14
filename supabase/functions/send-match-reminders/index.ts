/**
 * Match reminders, every 5 minutes by pg_cron (invoke-match-reminders). Scheduled
 * callers only (_shared/cronAuth.ts).
 *
 * For each tournament match in the next 24 h: its players (own match), people
 * following one of its players, and people following the match itself. Each
 * reminder is CLAIMED before it is sent (match_reminders.sent_at /
 * sent_fan_notifications row), so overlapping runs can't double-send, and the
 * claim is released when neither the in-app row nor any push reached the user.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getNotificationTargets } from "../_shared/notifications.ts";
import { friendlySlotLabel } from "../_shared/slotLabel.ts";
import { buildPushMessage, fcmConfigured, sendToTokens } from "../_shared/fcm.ts";
import { ANDROID_CHANNELS, MATCH_REMINDER_PREF } from "../_shared/channels.ts";
import { formatIstTime } from "../_shared/istTime.ts";
import { courtLabel } from "../_shared/courtQueue.ts";
import { authorizeScheduled, cronUnauthorized } from "../_shared/cronAuth.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// How long after a reminder's trigger time we may still fire it. Should be >=
// the cron interval so a reminder is never missed between runs.
const CATCHUP_WINDOW_MS = 15 * 60 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (!(await authorizeScheduled(req, { name: "send-match-reminders" }))) return cronUnauthorized();

  try {
    const canPush = fcmConfigured();
    const now = Date.now();

    // Upcoming TOURNAMENT matches within the next 24h that have a scheduled time
    // and have not started yet. (The app logs tournament matches only.)
    // Trashed tournaments keep their matches (so Restore brings the draw back);
    // skip them. Drafts stay in: a tournament is 'draft' until start_play.
    const { data: upcomingMatches, error: matchesError } = await supabase
      .from("tournament_matches")
      .select("id, scheduled_at, player1_id, player2_id, player3_id, player4_id, category, team1_label, team2_label, court_number, status, tournaments!inner(status)")
      .neq("tournaments.status", "deleted")
      .in("status", ["scheduled", "pending"])
      .not("scheduled_at", "is", null)
      .gt("scheduled_at", new Date(now).toISOString())
      .lt("scheduled_at", new Date(now + 24 * 60 * 60 * 1000).toISOString());

    if (matchesError) throw matchesError;

    let sentCount = 0;

    /**
     * Deliver one reminder: in-app row + push (pref-gated). True when at least
     * one channel reached the user. `notifiedThisMatch` makes sure a user who is
     * both a participant and a subscriber is told once per match per run.
     */
    const deliver = async (
      userId: string,
      title: string,
      body: string,
      type: string,
      notifiedThisMatch: Set<string>,
    ): Promise<boolean> => {
      if (notifiedThisMatch.has(userId)) return true;
      notifiedThisMatch.add(userId);

      // In-app notification (baseline channel)
      const { error: inAppErr } = await supabase.from("notifications").insert({
        user_id: userId,
        title,
        message: body,
        type,
        link: "/my-matches",
      });
      if (inAppErr) console.error(`[send-match-reminders] in-app to ${userId} failed:`, inAppErr.message);

      // Push: respects the user's master push toggle + "Match Reminders"
      let pushed = false;
      if (canPush) {
        try {
          const { pushTokens } = await getNotificationTargets(supabase, [userId], MATCH_REMINDER_PREF);
          const summary = await sendToTokens(
            pushTokens.map((t) => t.token),
            (token) =>
              buildPushMessage({
                token,
                title,
                body,
                channel: ANDROID_CHANNELS.matchAlerts,
                data: { type: "match_reminder", action: "view_match", link: "/my-matches" },
              }),
            { store: supabase },
          );
          pushed = summary.sent > 0;
          if (summary.failed) console.error(`[send-match-reminders] push to ${userId}: ${summary.failed}/${summary.total} failed`, summary.errors[0]);
        } catch (e) {
          console.error(`[send-match-reminders] push targets for ${userId} failed:`, e);
        }
      }
      return !inAppErr || pushed;
    };

    /** Claim a fan reminder (sent_fan_notifications row); false when another run has it. */
    const claimFan = async (matchId: string, userId: string): Promise<boolean> => {
      const { data, error } = await supabase
        .from("sent_fan_notifications")
        .upsert({ match_id: matchId, user_id: userId }, { onConflict: "user_id,match_id", ignoreDuplicates: true })
        .select("user_id");
      if (error) {
        console.error("[send-match-reminders] fan claim failed:", error.message);
        return false;
      }
      return (data ?? []).length > 0;
    };
    const releaseFan = async (matchId: string, userId: string) => {
      const { error } = await supabase.from("sent_fan_notifications").delete().eq("match_id", matchId).eq("user_id", userId);
      if (error) console.error("[send-match-reminders] fan release failed:", error.message);
    };

    for (const match of (upcomingMatches || [])) {
      const matchTime = new Date(match.scheduled_at).getTime();
      const isDue = (leadMins: number) => {
        const triggerTime = matchTime - leadMins * 60 * 1000;
        return now >= triggerTime && now - triggerTime < CATCHUP_WINDOW_MS;
      };
      const notifiedThisMatch = new Set<string>();
      const vs = `${friendlySlotLabel(match.team1_label || "Team 1")} vs ${friendlySlotLabel(match.team2_label || "Team 2")}`;
      const timeStr = formatIstTime(match.scheduled_at);
      const courtStr = match.court_number ? ` on ${courtLabel(String(match.court_number))}` : "";

      const participantIds = [match.player1_id, match.player2_id, match.player3_id, match.player4_id].filter(Boolean) as string[];

      // ── 1. Participants — reminder about YOUR OWN match ──
      for (const playerId of participantIds) {
        // Per-match override wins; else the player's global default.
        const { data: override } = await supabase
          .from("match_reminders")
          .select("remind_before_mins, sent_at")
          .eq("match_id", match.id)
          .eq("user_id", playerId)
          .maybeSingle();

        let leadMins: number | null = null;
        if (override) {
          if (override.sent_at) continue; // already sent
          leadMins = override.remind_before_mins;
        } else {
          const { data: profile } = await supabase
            .from("players")
            .select("default_match_reminder_mins")
            .eq("id", playerId)
            .maybeSingle();
          if (profile?.default_match_reminder_mins) leadMins = profile.default_match_reminder_mins;
        }
        if (leadMins === null || !isDue(leadMins)) continue;

        // Claim: stamp sent_at only if nobody has yet. An override row is
        // updated in place; otherwise a row is inserted (DO NOTHING on conflict).
        const stamp = new Date().toISOString();
        const { data: claimed, error: claimErr } = override
          ? await supabase
            .from("match_reminders")
            .update({ sent_at: stamp })
            .eq("match_id", match.id)
            .eq("user_id", playerId)
            .is("sent_at", null)
            .select("user_id")
          : await supabase
            .from("match_reminders")
            .upsert(
              { match_id: match.id, user_id: playerId, remind_before_mins: leadMins, sent_at: stamp },
              { onConflict: "match_id,user_id", ignoreDuplicates: true },
            )
            .select("user_id");
        if (claimErr) {
          console.error("[send-match-reminders] reminder claim failed:", claimErr.message);
          continue;
        }
        if (!claimed?.length) continue;

        const ok = await deliver(
          playerId,
          "🏸 Your match is coming up",
          `${vs} at ${timeStr} IST${courtStr}. Get ready!`,
          "match_reminder",
          notifiedThisMatch,
        );
        if (ok) {
          sentCount++;
        } else if (override) {
          // Nothing reached the player: un-stamp so the next run retries.
          await supabase.from("match_reminders").update({ sent_at: null }).eq("match_id", match.id).eq("user_id", playerId);
        } else {
          await supabase.from("match_reminders").delete().eq("match_id", match.id).eq("user_id", playerId);
        }
      }

      // ── 2. Player subscribers — someone you follow is about to play ──
      if (participantIds.length > 0) {
        const { data: playerSubs } = await supabase
          .from("user_player_subscriptions")
          .select("user_id, player_id, notify_before_mins, players!user_player_subscriptions_player_id_fkey(full_name)")
          .in("player_id", participantIds);

        for (const sub of (playerSubs || [])) {
          // Don't ping someone about their own match here — handled above.
          if (participantIds.includes(sub.user_id)) continue;
          if (!isDue(sub.notify_before_mins)) continue;
          if (!(await claimFan(match.id, sub.user_id))) continue;

          // deno-lint-ignore no-explicit-any
          const who = (sub as any).players?.full_name || "A player you follow";
          const ok = await deliver(
            sub.user_id,
            "🏸 A player you follow is about to play",
            `${who} plays at ${timeStr} IST${courtStr} — ${vs}`,
            "friend_match_reminder",
            notifiedThisMatch,
          );
          if (ok) sentCount++;
          else await releaseFan(match.id, sub.user_id);
        }
      }

      // ── 3. Specific-match subscribers — alert for THIS match ──
      const { data: matchSubs } = await supabase
        .from("user_match_notifications")
        .select("user_id, notify_before_mins")
        .eq("match_id", match.id);

      for (const alert of (matchSubs || [])) {
        if (participantIds.includes(alert.user_id)) continue; // own match handled above
        if (!isDue(alert.notify_before_mins)) continue;
        if (!(await claimFan(match.id, alert.user_id))) continue;

        const ok = await deliver(
          alert.user_id,
          "🏸 Match starting soon",
          `${vs} is starting at ${timeStr} IST${courtStr}!`,
          "friend_match_reminder",
          notifiedThisMatch,
        );
        if (ok) sentCount++;
        else await releaseFan(match.id, alert.user_id);
      }
    }

    return json({ success: true, sent: sentCount });
  } catch (error) {
    console.error("Error in send-match-reminders:", error);
    return json({ success: false, error: (error as Error)?.message ?? String(error) }, 500);
  }
});
