import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getNotificationTargets } from "../_shared/notifications.ts";
import { buildPushMessage, fcmConfigured, sendToTokens } from "../_shared/fcm.ts";
import { ANDROID_CHANNELS, MATCH_REMINDER_PREF } from "../_shared/channels.ts";
import { authorizeScheduled, cronUnauthorized } from "../_shared/cronAuth.ts";
import { computeDeadlineAlerts, deadlineText, type DeadlineTie } from "../_shared/lineupDeadline.ts";

/**
 * Team events: remind captains (and vice-captains) who haven't submitted a tie
 * lineup, ~60 and ~15 minutes before it closes. Runs every 5 min via pg_cron
 * (migration 20261015120000_lineup_deadline_reminders.sql). Dedupe table:
 * lineup_deadline_alerts (tie_id, side, threshold). Scheduled callers only
 * (_shared/cronAuth.ts).
 */

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (!(await authorizeScheduled(req, { name: "lineup-deadline-reminders" }))) return cronUnauthorized();
  try {
    const now = Date.now();
    // Ties that could have a deadline in the next hour (deadline or start within ~2h).
    const horizon = new Date(now + 2 * 60 * 60_000).toISOString();
    const nowIso = new Date(now).toISOString();
    // Skip ties of trashed tournaments. Drafts stay in: a tournament is
    // 'draft' until start_play, and the first lineups are due before that.
    const { data: ties, error } = await admin
      .from("tournament_ties")
      .select("id, tie_code, state, scheduled_at, lineup_deadline, team_a_id, team_b_id, tournaments!inner(status)")
      .neq("tournaments.status", "deleted")
      .in("state", ["SCHEDULED", "AWAITING_LINEUPS"])
      .or(
        `and(lineup_deadline.gt.${nowIso},lineup_deadline.lte.${horizon}),` +
          `and(lineup_deadline.is.null,scheduled_at.gt.${nowIso},scheduled_at.lte.${horizon})`,
      );
    if (error) throw error;
    if (!ties?.length) return json({ success: true, sent: 0 });

    const tieIds = ties.map((t) => t.id);
    const [{ data: lineups }, { data: sentRows }] = await Promise.all([
      admin.from("tie_lineups").select("tie_id, side").in("tie_id", tieIds),
      admin.from("lineup_deadline_alerts").select("tie_id, side, threshold").in("tie_id", tieIds),
    ]);
    const submitted = new Set((lineups ?? []).map((l) => `${l.tie_id}:${l.side}`));
    const sent = new Set((sentRows ?? []).map((r) => `${r.tie_id}:${r.side}:${r.threshold}`));
    const alerts = computeDeadlineAlerts(ties as DeadlineTie[], submitted, sent, now);
    if (!alerts.length) return json({ success: true, sent: 0 });

    const teamIds = Array.from(new Set(ties.flatMap((t) => [t.team_a_id, t.team_b_id]).filter(Boolean)));
    const [{ data: teams }, { data: vices }] = await Promise.all([
      admin.from("tournament_teams").select("id, name, short_name, captain_id").in("id", teamIds),
      admin
        .from("tournament_team_members")
        .select("team_id, player_id")
        .in("team_id", teamIds)
        .eq("role", "VICE_CAPTAIN")
        .eq("status", "ACTIVE"),
    ]);
    const teamById = new Map((teams ?? []).map((t) => [t.id, t]));

    let pushOk = fcmConfigured();
    let sentCount = 0;

    for (const a of alerts) {
      // Claim first; an overlapping run gets nothing back and skips.
      const { data: claimed } = await admin
        .from("lineup_deadline_alerts")
        .upsert({ tie_id: a.tieId, side: a.side, threshold: a.threshold }, { onConflict: "tie_id,side,threshold", ignoreDuplicates: true })
        .select("tie_id");
      if (!claimed?.length) continue;

      const team = teamById.get(a.teamId);
      if (!team) continue;
      const tie = ties.find((t) => t.id === a.tieId)!;
      const oppId = a.side === "A" ? tie.team_b_id : tie.team_a_id;
      const opp = oppId ? teamById.get(oppId)?.short_name || teamById.get(oppId)?.name || null : null;
      const { title, body } = deadlineText(a, tie.tie_code, opp);
      const link = `/team-hub/${team.id}`;
      const recipients = Array.from(
        new Set([team.captain_id, ...(vices ?? []).filter((v) => v.team_id === team.id).map((v) => v.player_id)].filter(Boolean)),
      ) as string[];

      const { error: inAppErr } = await admin.from("notifications").insert(
        recipients.map((user_id) => ({ user_id, title, message: body, type: "lineup_deadline", link })),
      );
      if (inAppErr) console.error("lineup_deadline in-app insert failed", inAppErr);
      else sentCount += recipients.length;
      if (!pushOk) continue;

      try {
        const { pushTokens } = await getNotificationTargets(admin, recipients, MATCH_REMINDER_PREF);
        const summary = await sendToTokens(
          pushTokens.map((t) => t.token),
          (token) => buildPushMessage({ token, title, body, channel: ANDROID_CHANNELS.matchAlerts, data: { type: "lineup_deadline", link } }),
          { store: admin },
        );
        if (summary.fatal) pushOk = false;
      } catch (e) {
        console.error("lineup_deadline push targets failed", e);
      }
    }
    return json({ success: true, sent: sentCount });
  } catch (e: any) {
    console.error("lineup-deadline-reminders failed", e);
    return json({ success: false, error: e?.message ?? String(e) }, 500);
  }
});
