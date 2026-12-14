/**
 * match-notifier: email + push "your match is starting soon" reminders to the
 * players and umpire of a tournament match.
 *
 * Deployed with --no-verify-jwt, so every path checks its caller here:
 * - { type: "manual", match_id }: a signed-in manager of the match's
 *   tournament (owner, ORGANIZER official, site admin) or one of the match's
 *   officials (can_umpire_match: its umpire, UMPIRE/REFEREE officials). At most
 *   one manual reminder per match per 10 minutes (edge_function_cooldowns).
 *   Draft and trashed tournaments get no reminders.
 * - anything else: the automatic sweep (matches starting in the next 30 min +
 *   fan reminders). Scheduled callers only: x-cron-secret or service role
 *   (_shared/cronAuth.ts). It has no pg_cron job today (removed in
 *   20260817192216); send-match-reminders does the scheduled reminders.
 *
 * A match's reminder counts as sent only when at least one email or push went
 * out; otherwise the claim is released and a later run tries again.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { getNotificationTargets } from "../_shared/notifications.ts";
import { friendlySlotLabel } from "../_shared/slotLabel.ts";
import { escapeHtml } from "../_shared/emailOutcome.ts";
import { buildPushMessage, fcmConfigured, sendToTokens } from "../_shared/fcm.ts";
import { ANDROID_CHANNELS, MATCH_REMINDER_PREF } from "../_shared/channels.ts";
import { createTransporter, mailFrom } from "../_shared/mailer.ts";
import { formatIstDayTime } from "../_shared/istTime.ts";
import { courtLabel } from "../_shared/courtQueue.ts";
import { claimCooldown, getCaller, managesTournament, releaseCooldown } from "../_shared/auth.ts";
import { authorizeScheduled, cronUnauthorized } from "../_shared/cronAuth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANUAL_COOLDOWN_SECONDS = 10 * 60;
/** Tournaments nobody outside the organisers can see: never remind about them. */
const HIDDEN_STATUSES = new Set(["draft", "deleted"]);

// deno-lint-ignore no-explicit-any
type Admin = any;
// deno-lint-ignore no-explicit-any
type MatchRow = Record<string, any>;

interface Delivery {
  /** Emails + push sends tried. */
  attempted: number;
  /** Of those, accepted by the mail server / FCM. */
  succeeded: number;
}

function courtText(court: unknown, fallback: string): string {
  return court ? courtLabel(String(court)) : fallback;
}

async function dispatchNotifications(supabase: Admin, match: MatchRow, tournament: { name?: string } | null): Promise<Delivery> {
  const playerIds = Array.from(
    new Set([match.player1_id, match.player2_id, match.player3_id, match.player4_id, match.umpired_by].filter(Boolean)),
  ) as string[];
  if (playerIds.length === 0) return { attempted: 0, succeeded: 0 };

  const { data: players, error: playersErr } = await supabase.from("players").select("id, full_name").in("id", playerIds);
  if (playersErr) throw new Error(`players lookup failed: ${playersErr.message}`);
  const nameById = new Map<string, string>((players ?? []).map((p: { id: string; full_name: string | null }) => [p.id, p.full_name ?? ""]));

  // Who may get email / push: master switches + "Match Reminders". Throws on a
  // database error, so the caller releases its claim and a later run retries.
  const targets = await getNotificationTargets(supabase, playerIds, MATCH_REMINDER_PREF);
  const emailByUser = new Map<string, string>();
  for (const e of targets.emails) {
    const to = e.iisc_email || e.email;
    if (to) emailByUser.set(e.user_id, to);
  }
  const tokensByUser = new Map<string, string[]>();
  for (const t of targets.pushTokens) {
    const list = tokensByUser.get(t.user_id) ?? [];
    if (!list.includes(t.token)) list.push(t.token);
    tokensByUser.set(t.user_id, list);
  }

  const transporter = emailByUser.size > 0 ? createTransporter("match-notifier") : null;
  const dateTimeStr = match.scheduled_at ? formatIstDayTime(match.scheduled_at) : "soon (time to be confirmed)";
  const roundStr = match.round_name ? ` - ${match.round_name}` : "";
  const delivery: Delivery = { attempted: 0, succeeded: 0 };

  for (const pId of playerIds) {
    if (!nameById.has(pId)) continue;
    const isUmpire = pId === match.umpired_by;
    const isTeam1 = pId === match.player1_id || pId === match.player3_id;
    const isTeam2 = pId === match.player2_id || pId === match.player4_id;
    const opponentLabel = friendlySlotLabel(isTeam1 ? match.team2_label : isTeam2 ? match.team1_label : "TBD");

    let partnerLabel = "";
    if (isTeam1 && match.player1_id && match.player3_id) {
      partnerLabel = nameById.get(pId === match.player1_id ? match.player3_id : match.player1_id) ?? "";
    } else if (isTeam2 && match.player2_id && match.player4_id) {
      partnerLabel = nameById.get(pId === match.player2_id ? match.player4_id : match.player2_id) ?? "";
    }

    let title: string;
    let body: string;
    if (isUmpire) {
      title = `🏸 Umpiring Duty: Match ${match.match_code} (${match.category}${roundStr})`;
      body = `You are scheduled to umpire match ${match.match_code} (${match.category}) ${dateTimeStr} on ${courtText(match.court_number, "a TBA court")}.`;
    } else {
      title = `🏸 Match ${match.match_code} Starting Soon: ${match.category}${roundStr}`;
      const who = partnerLabel ? `You and ${partnerLabel}` : "You";
      body = opponentLabel && opponentLabel !== "TBD" && opponentLabel !== "BYE"
        ? `${who} are up against ${opponentLabel} ${dateTimeStr} on ${courtText(match.court_number, "a TBA court")}.`
        : `Your ${match.category} match is scheduled for ${dateTimeStr} on ${courtText(match.court_number, "a TBA court")}.`;
    }

    // 1. Email (every interpolated value is escaped: names and labels are typed by people).
    const to = emailByUser.get(pId);
    if (transporter && to) {
      const e = (v: unknown) => escapeHtml(String(v ?? ""));
      const row = (label: string, value: string, extra = "") =>
        `<tr><td style="padding: 4px 0; color: #6b7280;">${label}:</td><td style="font-weight: bold; text-align: right;${extra}">${e(value)}</td></tr>`;
      delivery.attempted++;
      try {
        await transporter.sendMail({
          from: mailFrom(),
          to,
          subject: title,
          html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; background: #f9fafb; border-radius: 8px;">
            <h2 style="color: #3b82f6;">🏸 ${e(tournament?.name ?? "Tournament")}</h2>
            <p>Hi ${e(nameById.get(pId))},</p>
            <p style="font-size: 16px; color: #1f2937;">${e(body)}</p>
            <div style="margin-top: 20px; padding: 15px; background: #fff; border-radius: 8px; border: 1px solid #e5e7eb;">
              <table style="width: 100%; font-size: 14px;">
                ${row("Match Number", match.match_code ?? "")}
                ${row("Category", match.category ?? "")}
                ${row("Round", match.round_name || "N/A")}
                ${!isUmpire ? row("Opponent", opponentLabel || "TBD") : ""}
                ${row("Court", courtText(match.court_number, "TBA"))}
                ${row("Time", dateTimeStr, " color: #3b82f6;")}
              </table>
            </div>
            <p style="margin-top: 20px; color: #6b7280; font-size: 12px; font-weight: bold;">Please report to the desk 10 minutes early. Good luck!</p>
          </div>
        `,
        });
        delivery.succeeded++;
      } catch (err) {
        console.error(`[match-notifier] email to player ${pId} failed:`, err);
      }
    }

    // 2. Push
    const tokens = tokensByUser.get(pId) ?? [];
    if (tokens.length > 0) {
      const summary = await sendToTokens(
        tokens,
        (token) =>
          buildPushMessage({
            token,
            title,
            body,
            channel: ANDROID_CHANNELS.matchAlerts,
            data: { matchId: match.id, match_id: match.id, tournament_id: match.tournament_id, type: "match_reminder", action: "view_match" },
          }),
        { store: supabase },
      );
      delivery.attempted += summary.total;
      delivery.succeeded += summary.sent;
      if (summary.failed) console.error(`[match-notifier] push to player ${pId}: ${summary.failed}/${summary.total} failed`, summary.errors[0]);
    }
  }
  return delivery;
}

/** Followers of a match / player: push before the match (shared dedupe table with send-match-reminders). */
async function dispatchFanNotifications(supabase: Admin, tournamentIds: string[]): Promise<number> {
  if (!fcmConfigured()) return 0;

  const now = new Date();
  const in24Hours = new Date(now.getTime() + 24 * 60 * 60000);
  const { data: futureMatches, error } = await supabase
    .from("tournament_matches")
    .select("id, tournament_id, match_code, category, scheduled_at, team1_label, team2_label, player1_id, player2_id, player3_id, player4_id")
    .in("tournament_id", tournamentIds)
    .gte("scheduled_at", now.toISOString())
    .lte("scheduled_at", in24Hours.toISOString());
  if (error) throw new Error(`fan matches lookup failed: ${error.message}`);
  if (!futureMatches || futureMatches.length === 0) return 0;

  const matchIds = futureMatches.map((m: MatchRow) => m.id);
  const playerIds = new Set<string>();
  for (const m of futureMatches) for (const p of [m.player1_id, m.player2_id, m.player3_id, m.player4_id]) if (p) playerIds.add(p);

  const [{ data: matchSubs }, { data: playerSubs }, { data: sentNotifs }] = await Promise.all([
    supabase.from("user_match_notifications").select("user_id, match_id, notify_before_mins").in("match_id", matchIds),
    supabase.from("user_player_subscriptions").select("user_id, player_id, notify_before_mins").in("player_id", Array.from(playerIds)),
    supabase.from("sent_fan_notifications").select("user_id, match_id").in("match_id", matchIds),
  ]);

  const sentSet = new Set<string>((sentNotifs ?? []).map((s: MatchRow) => `${s.user_id}_${s.match_id}`));
  const toSend: { user_id: string; match: MatchRow; minsBefore: number }[] = [];

  for (const match of futureMatches) {
    if (!match.scheduled_at) continue;
    const minsUntilMatch = Math.floor((new Date(match.scheduled_at).getTime() - now.getTime()) / 60000);
    const usersToNotify = new Map<string, number>();
    for (const sub of (matchSubs ?? []).filter((s: MatchRow) => s.match_id === match.id)) {
      if (minsUntilMatch <= sub.notify_before_mins && minsUntilMatch >= 0) usersToNotify.set(sub.user_id, sub.notify_before_mins);
    }
    const mPlayerIds = [match.player1_id, match.player2_id, match.player3_id, match.player4_id].filter(Boolean);
    for (const sub of (playerSubs ?? []).filter((s: MatchRow) => mPlayerIds.includes(s.player_id))) {
      if (minsUntilMatch <= sub.notify_before_mins && minsUntilMatch >= 0) {
        if ((usersToNotify.get(sub.user_id) ?? -1) < sub.notify_before_mins) usersToNotify.set(sub.user_id, sub.notify_before_mins);
      }
    }
    for (const [userId, minsBefore] of usersToNotify) {
      const key = `${userId}_${match.id}`;
      if (sentSet.has(key)) continue;
      sentSet.add(key);
      toSend.push({ user_id: userId, match, minsBefore });
    }
  }
  if (toSend.length === 0) return 0;

  // Same preference as every other match reminder ("Match Reminders").
  const { pushTokens } = await getNotificationTargets(supabase, Array.from(new Set(toSend.map((n) => n.user_id))), MATCH_REMINDER_PREF);
  const tokensMap = new Map<string, string[]>();
  for (const t of pushTokens) tokensMap.set(t.user_id, [...(tokensMap.get(t.user_id) ?? []), t.token]);

  let delivered = 0;
  for (const n of toSend) {
    const tokens = tokensMap.get(n.user_id);
    if (!tokens || tokens.length === 0) continue;

    // Claim first: a concurrent run (or send-match-reminders) gets nothing back and skips.
    const { data: claimed, error: claimErr } = await supabase
      .from("sent_fan_notifications")
      .upsert({ user_id: n.user_id, match_id: n.match.id }, { onConflict: "user_id,match_id", ignoreDuplicates: true })
      .select("user_id");
    if (claimErr) {
      console.error("[match-notifier] fan claim failed", claimErr);
      continue;
    }
    if (!claimed?.length) continue;

    const m = n.match;
    const title = `🏸 Match starting in ${n.minsBefore} min${n.minsBefore === 1 ? "" : "s"}`;
    const body = `${friendlySlotLabel(m.team1_label || "TBD")} vs ${friendlySlotLabel(m.team2_label || "TBD")} (${m.category})`;
    const summary = await sendToTokens(
      tokens,
      (token) =>
        buildPushMessage({
          token,
          title,
          body,
          channel: ANDROID_CHANNELS.matchAlerts,
          data: { matchId: m.id, match_id: m.id, tournament_id: m.tournament_id, type: "fan_reminder", action: "view_match" },
        }),
      { store: supabase },
    );
    if (summary.sent > 0) {
      delivered++;
    } else {
      // Nothing reached the user: drop the claim so the next run tries again.
      const { error: relErr } = await supabase.from("sent_fan_notifications").delete().eq("user_id", n.user_id).eq("match_id", m.id);
      if (relErr) console.error("[match-notifier] could not release fan claim", relErr);
    }
  }
  return delivered;
}

async function runAutoReminders(supabase: Admin): Promise<string> {
  const { data: tournaments, error: tErr } = await supabase
    .from("tournaments")
    .select("id, name")
    .or("auto_reminders_enabled.eq.true,auto_reminders_enabled.is.null")
    .neq("status", "draft")
    .neq("status", "completed")
    .neq("status", "deleted");
  if (tErr) throw new Error(`tournaments lookup failed: ${tErr.message}`);
  if (!tournaments || tournaments.length === 0) return "No active auto-reminder tournaments";

  const tournamentIds = tournaments.map((t: { id: string }) => t.id);
  const now = new Date();
  const in30Mins = new Date(now.getTime() + 30 * 60000);
  const { data: matches, error: mErr } = await supabase
    .from("tournament_matches")
    .select("*, tournaments(id, name, status)")
    .in("tournament_id", tournamentIds)
    .gte("scheduled_at", now.toISOString())
    .lte("scheduled_at", in30Mins.toISOString())
    .eq("reminder_sent", false);
  if (mErr) throw new Error(`matches lookup failed: ${mErr.message}`);

  let sent = 0;
  for (const match of matches ?? []) {
    // Claim: only the run that flips reminder_sent false -> true sends.
    const { data: claimed, error: claimErr } = await supabase
      .from("tournament_matches")
      .update({ reminder_sent: true })
      .eq("id", match.id)
      .eq("reminder_sent", false)
      .select("id");
    if (claimErr || !claimed?.length) continue;

    let delivery: Delivery;
    try {
      delivery = await dispatchNotifications(supabase, match, match.tournaments);
    } catch (e) {
      console.error(`[match-notifier] match ${match.id} failed:`, e);
      delivery = { attempted: 1, succeeded: 0 };
    }
    if (delivery.attempted > 0 && delivery.succeeded === 0) {
      // Nobody was reached: release the claim so the next run retries.
      await supabase.from("tournament_matches").update({ reminder_sent: false }).eq("id", match.id);
    } else {
      sent++;
    }
  }

  let fans = 0;
  try {
    fans = await dispatchFanNotifications(supabase, tournamentIds);
  } catch (e) {
    console.error("[match-notifier] fan reminders failed:", e);
  }
  return `Sent reminders for ${sent} matches (${fans} fan reminders)`;
}

async function runManual(req: Request, supabase: Admin, matchId: unknown): Promise<Response> {
  if (typeof matchId !== "string" || !UUID_RE.test(matchId)) return json({ error: "match_id required" }, 400);

  const caller = await getCaller(req);
  if (!caller) return json({ error: "Sign in required" }, 401);

  const { data: match, error } = await supabase
    .from("tournament_matches")
    .select("*, tournaments(id, name, status)")
    .eq("id", matchId)
    .maybeSingle();
  if (error) throw new Error(`match lookup failed: ${error.message}`);
  if (!match) return json({ error: "Match not found" }, 404);

  // Organisers (and admins), or this match's officials.
  let allowed = await managesTournament(caller, match.tournament_id);
  if (!allowed) {
    const { data: canUmpire } = await supabase.rpc("can_umpire_match", { p_match_id: matchId, p_uid: caller.id });
    allowed = canUmpire === true;
  }
  if (!allowed) return json({ error: "Only this tournament's organisers or this match's officials can send reminders" }, 403);

  if (!match.tournaments || HIDDEN_STATUSES.has(match.tournaments.status)) {
    return json({ error: "This tournament is a draft or in the trash, so no reminders go out" }, 409);
  }

  const key = `match-reminder:${matchId}`;
  if (!(await claimCooldown(supabase, key, MANUAL_COOLDOWN_SECONDS))) {
    return json({ error: "A reminder for this match went out in the last 10 minutes", cooldown: true }, 429);
  }

  let delivery: Delivery;
  try {
    delivery = await dispatchNotifications(supabase, match, match.tournaments);
  } catch (e) {
    await releaseCooldown(supabase, key);
    throw e;
  }
  if (delivery.attempted > 0 && delivery.succeeded === 0) {
    await releaseCooldown(supabase, key);
    return json({ error: "No reminder could be delivered (email and push both failed)" }, 502);
  }

  // A manual reminder counts as this match's reminder: the automatic sweep won't repeat it.
  await supabase.from("tournament_matches").update({ reminder_sent: true }).eq("id", matchId);
  return json({
    message: delivery.attempted > 0 ? "Reminder sent manually!" : "Nobody to remind: no player has email or push turned on",
    sent: delivery.succeeded,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
    const rawBody = await req.json().catch(() => ({}));
    const { type, match_id } = (rawBody ?? {}) as { type?: string; match_id?: unknown };

    if (type === "manual") return await runManual(req, supabase, match_id);

    if (!(await authorizeScheduled(req, { name: "match-notifier" }))) return cronUnauthorized(corsHeaders);
    const message = await runAutoReminders(supabase);
    return json({ message });
  } catch (err) {
    console.error("[match-notifier] Error:", err);
    return json({ error: (err as Error)?.message ?? String(err) }, 500);
  }
});
