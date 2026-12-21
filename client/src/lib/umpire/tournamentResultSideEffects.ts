import type { BwfMatchState } from "@/types/umpire";
import type { submitTournamentMatch } from "@/services/tournamentService";
import { supabase } from "@/lib/supabase";

/**
 * Background work after a tournament result is saved: persist the real
 * start/end times, then (if the result was newly applied) post the club alert
 * and push the score. Players' and followers' bell entries and personal
 * pushes come from the database when the match completes.
 */
export async function runTournamentResultSideEffects({
  matchId,
  matchStartTs,
  matchEndTs,
  submission,
  match,
  scoreStr,
}: {
  matchId: string;
  matchStartTs: number;
  matchEndTs: number;
  submission: Awaited<ReturnType<typeof submitTournamentMatch>>;
  match: BwfMatchState;
  scoreStr: string;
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
    // The in-app banner (push_match_alert writes site_data.match_alert).
    await supabase.rpc("push_match_alert", { p_message: notifMsg });
    // The club-wide score push; the function builds the text from the match row
    // and leaves out the match's own players.
    await supabase.functions.invoke("push-live-score", {
      body: { match_id: matchId },
    });
    // No bell entries from here: the database writes one per player (with
    // "what's next") and per follower when the match completes.
  } catch (e) {
    console.error("Notification push error:", e);
  }
}
