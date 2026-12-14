import type { BwfMatchState } from "@/types/umpire";
import { type MatchData } from "./types";

export function parseBwfMatchStateToLiveMatch(bwf: BwfMatchState, matchData?: MatchData): MatchData {
  const t1_points = bwf.t1?.score ?? 0;
  const t2_points = bwf.t2?.score ?? 0;
  const t1_sets = bwf.t1?.games ?? 0;
  const t2_sets = bwf.t2?.games ?? 0;
  const server = bwf.serverTeam || 1;
  const ptsToWin = bwf.pointsToWin || 21;
  
  const is_deuce = t1_points >= ptsToWin - 1 && t2_points >= ptsToWin - 1 && t1_points === t2_points;
  const is_match_point = (t1_points >= ptsToWin - 1 && t1_points > t2_points && t1_sets === Math.ceil((bwf.bestOfSets || 3)/2) - 1) ||
                         (t2_points >= ptsToWin - 1 && t2_points > t1_points && t2_sets === Math.ceil((bwf.bestOfSets || 3)/2) - 1);
  const is_game_point = !is_match_point && ((t1_points >= ptsToWin - 1 && t1_points > t2_points) || (t2_points >= ptsToWin - 1 && t2_points > t1_points));

  const t1Label = bwf.t1?.p2Name ? `${bwf.t1.p1Name} & ${bwf.t1.p2Name}` : bwf.t1?.p1Name || matchData?.team1_label || "Team 1";
  const t2Label = bwf.t2?.p2Name ? `${bwf.t2.p1Name} & ${bwf.t2.p2Name}` : bwf.t2?.p1Name || matchData?.team2_label || "Team 2";

  return {
    id: bwf.id || matchData?.id || "",
    category: bwf.category || matchData?.category || "LIVE",
    round_name: bwf.matchNumber || matchData?.round_name || "Court Match",
    team1_label: t1Label,
    team2_label: t2Label,
    status: bwf.status || matchData?.status || "in_progress",
    sets_history: bwf.setsHistory || matchData?.sets_history || [],
    live_score: {
      t1_points,
      t2_points,
      t1_sets,
      t2_sets,
      server,
      current_set: (t1_sets + t2_sets) + 1,
      is_deuce,
      is_match_point,
      is_game_point
    }
  };
}

export function parseMatchScore(m: any, prevLive?: MatchData | null): MatchData {
  let t1_points = 0;
  let t2_points = 0;
  let t1_sets = 0;
  let t2_sets = 0;
  let server: 1 | 2 = prevLive?.live_score?.server || 1;
  let is_deuce = false;
  let is_match_point = false;
  let is_game_point = false;

  if (m.score) {
    const sets = (m.sets_history || [m.score]).filter(Boolean);
    t1_sets = 0;
    t2_sets = 0;
    for (const s of sets) {
      const parts = s.split("-").map((n: string) => parseInt(n.trim()) || 0);
      if (parts[0] > parts[1] && (parts[0] >= 21 || parts[0] - parts[1] >= 2)) t1_sets++;
      else if (parts[1] > parts[0] && (parts[1] >= 21 || parts[1] - parts[0] >= 2)) t2_sets++;
    }
    const lastSet = sets[sets.length - 1] || m.score;
    const parts = lastSet.split("-").map((n: string) => parseInt(n.trim()) || 0);
    t1_points = parts[0] || 0;
    t2_points = parts[1] || 0;

    if (t1_points >= 20 && t2_points >= 20) is_deuce = true;
    const ptsToWin = m.points_to_win || 21;
    const bestOf = m.best_of_sets || 3;
    const setsToWin = Math.ceil(bestOf / 2);

    if ((t1_points >= ptsToWin - 1 && t1_points > t2_points) || (t2_points >= ptsToWin - 1 && t2_points > t1_points)) {
      if (t1_sets === setsToWin - 1 || t2_sets === setsToWin - 1) {
        is_match_point = true;
      } else {
        is_game_point = true;
      }
    }
  }

  return {
    ...m,
    team1_label: prevLive?.team1_label || m.team1_label,
    team2_label: prevLive?.team2_label || m.team2_label,
    live_score: {
      t1_points,
      t2_points,
      t1_sets,
      t2_sets,
      server,
      current_set: (t1_sets + t2_sets) + 1,
      is_deuce,
      is_match_point,
      is_game_point
    }
  };
}
