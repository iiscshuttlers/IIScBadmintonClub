import type { BwfMatchState } from "@/types/umpire";
import type { submitTournamentMatch } from "@/services/tournamentService";
import { supabase } from "@/lib/supabase";

/**
 * Background work after a tournament result is saved: persist the real
 * start/end times, then (if the result was newly applied) post the club alert,
 * push the score and drop a bell notification for everyone involved.
 */
export async function runTournamentResultSideEffects({
  matchId,
  matchStartTs,
  matchEndTs,
  submission,
  match,
  scoreStr,
  userId,
}: {
  matchId: string;
  matchStartTs: number;
  matchEndTs: number;
  submission: Awaited<ReturnType<typeof submitTournamentMatch>>;
  match: BwfMatchState;
  scoreStr: string;
  userId: string;
}) {
  // Best-effort: a failure here shouldn't block the match result itself from saving.
  await supabase.rpc("set_tournament_match_times", {
    p_match_id: matchId,
    p_started_at: new Date(matchStartTs).toISOString(),
    p_ended_at: new Date(matchEndTs).toISOString(),
  }).then(({ error: timesError }) => {
    if (timesError) console.error("Failed to persist match start/end times", timesError);
  });
  if (!submission.applied) return;
  const notifMsg = `🏆 Tournament: ${match.t1.p1Name}${match.t1.p2Name ? ` & ${match.t1.p2Name}` : ""} vs ${match.t2.p1Name}${match.t2.p2Name ? ` & ${match.t2.p2Name}` : ""} — ${scoreStr}`;
  try {
    await supabase.from("site_data").upsert({
      key: "match_alert",
      value: { message: notifMsg, time: Date.now() },
    });
    await supabase.rpc("push_match_alert", { p_message: notifMsg });
    // The function builds the push text from the match row.
    await supabase.functions.invoke("push-live-score", {
      body: { match_id: matchId },
    });
    const authUser = (await supabase.auth.getUser()).data.user;
    const isUuid = (s?: string) => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
    const pIds = Array.from(new Set([match.t1.p1Id, match.t1.p2Id, match.t2.p1Id, match.t2.p2Id, userId, authUser?.id].filter(isUuid)));
    if (pIds.length > 0) {
      const rows = pIds.map(pid => ({
        user_id: pid,
        title: "🏆 Tournament Match Result",
        message: notifMsg,
        type: "match_result",
        link: "/tournaments",
        is_read: false,
      }));
      const { error: notifErr } = await supabase.from("notifications").insert(rows);
      if (notifErr) console.error("Failed to insert notification rows:", notifErr);
      window.dispatchEvent(new Event("notifications_changed"));
    }
  } catch (e) {
    console.error("Notification push error:", e);
  }
}
