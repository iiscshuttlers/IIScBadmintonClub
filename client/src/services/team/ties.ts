import { supabase } from "@/lib/supabase";
import type { TablesInsert, TablesUpdate } from "@/lib/supabase-types-auto";
import type { TournamentTie } from "./types";

/** Ties and their rubbers: fixtures, schedules, results and qualifiers. Part of teamService. */
export const teamTiesApi = {
  async getTournamentTies(tournamentId: string): Promise<TournamentTie[]> {
    const { data, error } = await supabase
      .from("tournament_ties")
      .select(`
        *,
        team_a:tournament_teams!tournament_ties_team_a_id_fkey(id, name, short_name, logo_url),
        team_b:tournament_teams!tournament_ties_team_b_id_fkey(id, name, short_name, logo_url),
        matches:tournament_matches(id, status, court_number, rubber_order, match_code)
      `)
      .eq("tournament_id", tournamentId)
      .order("round_number", { ascending: true })
      .order("tie_code", { ascending: true });

    if (error) throw error;
    return (data ?? []) as unknown as TournamentTie[];
  },

  async createTie(tieData: {
    tournamentId: string;
    teamAId: string;
    teamBId: string;
    tieCode: string;
    stage?: string;
    advancesTo?: string | null;
    advancesSlot?: string | null;
    court?: string | null;
    scheduledAt?: string | null;
  }): Promise<TournamentTie> {
    const { data, error } = await supabase
      .from("tournament_ties")
      .insert({
        tournament_id: tieData.tournamentId,
        team_a_id: tieData.teamAId,
        team_b_id: tieData.teamBId,
        tie_code: tieData.tieCode,
        stage: tieData.stage || "POOL",
        advances_to_tie: tieData.advancesTo || null,
        advances_to_slot: tieData.advancesSlot || null,
        scheduled_at: tieData.scheduledAt || null,
      })
      .select()
      .single();

    if (error) throw error;
    return data as unknown as TournamentTie;
  },

  async updateTieSchedule(
    tieId: string,
    court: string | null,
    scheduledAt: string | null,
  ): Promise<void> {
    const { error: tieErr } = await supabase
      .from("tournament_ties")
      .update({ scheduled_at: scheduledAt })
      .eq("id", tieId);

    if (tieErr) throw tieErr;

    if (court || scheduledAt) {
      const updates: { court_number?: string | null; scheduled_at?: string | null } = {};
      if (court) updates.court_number = court;
      if (scheduledAt) updates.scheduled_at = scheduledAt;

      const { error: matchErr } = await supabase
        .from("tournament_matches")
        .update(updates)
        .eq("tie_id", tieId);

      if (matchErr) throw matchErr;
    }
  },

  async getTieMatches(tieId: string) {
    const { data, error } = await supabase
      .from("tournament_matches")
      .select(`
        *,
        player1:players!tournament_matches_player1_id_fkey(id, full_name),
        player2:players!tournament_matches_player2_id_fkey(id, full_name),
        player3:players!tournament_matches_player3_id_fkey(id, full_name),
        player4:players!tournament_matches_player4_id_fkey(id, full_name)
      `)
      .eq("tie_id", tieId)
      .order("rubber_order", { ascending: true, nullsFirst: false });

    if (error) throw error;
    return data ?? [];
  },

  async resolveTie(params: {
    tieId: string;
    winnerId: string;
    scoreA?: number;
    scoreB?: number;
    rubberScores?: Record<string, { winnerSide: number; score: string }>;
  }): Promise<void> {
    if (params.rubberScores) {
      for (const [matchId, matchData] of Object.entries(params.rubberScores)) {
        await supabase
          .from("tournament_matches")
          .update({
            winner_side: matchData.winnerSide,
            score: matchData.score,
            status: "completed",
          })
          .eq("id", matchId);
      }
    }

    const updatePayload: { score_team_a?: number; score_team_b?: number } = {};
    if (params.scoreA !== undefined && params.scoreA !== null) {
      updatePayload.score_team_a = params.scoreA;
    }
    if (params.scoreB !== undefined && params.scoreB !== null) {
      updatePayload.score_team_b = params.scoreB;
    }

    if (Object.keys(updatePayload).length > 0) {
      await supabase
        .from("tournament_ties")
        .update(updatePayload)
        .eq("id", params.tieId);
    }

    const { error } = await supabase.rpc("set_tie_result", {
      p_tie_id: params.tieId,
      p_winner_team_id: params.winnerId,
      p_note: "Resolved by manager",
    });

    if (error) throw error;
  },

  async deleteTournamentTies(tournamentId: string): Promise<void> {
    const { error } = await supabase.from("tournament_ties").delete().eq("tournament_id", tournamentId);
    if (error) throw error;
  },

  async insertTournamentTies(ties: Array<TablesInsert<"tournament_ties">>): Promise<Array<Record<string, unknown>>> {
    const { data, error } = await supabase.from("tournament_ties").insert(ties).select();
    if (error) throw error;
    return (data ?? []) as Array<Record<string, unknown>>;
  },

  async updateTournamentTie(tieId: string, patch: TablesUpdate<"tournament_ties">): Promise<void> {
    const { error } = await supabase.from("tournament_ties").update(patch).eq("id", tieId);
    if (error) throw error;
  },

  async insertTournamentMatches(matches: Array<TablesInsert<"tournament_matches">>): Promise<void> {
    const { error } = await supabase.from("tournament_matches").insert(matches);
    if (error) throw error;
  },

  async populatePlayoffQualifiers(tournamentId: string): Promise<unknown> {
    const { data, error } = await supabase.rpc("populate_playoff_qualifiers_from_standings", {
      p_tournament_id: tournamentId,
    });
    if (error) throw error;
    return data;
  },

  async getTournamentRubbers(tournamentId: string): Promise<Array<Record<string, unknown>>> {
    const { data, error } = await supabase
      .from("tournament_matches")
      .select(`
        *,
        player1:players!tournament_matches_player1_id_fkey(id, full_name, avatar_url),
        player2:players!tournament_matches_player2_id_fkey(id, full_name, avatar_url),
        player3:players!tournament_matches_player3_id_fkey(id, full_name, avatar_url),
        player4:players!tournament_matches_player4_id_fkey(id, full_name, avatar_url),
        revealer:players!tournament_matches_revealed_by_fkey(id, full_name)
      `)
      .eq("tournament_id", tournamentId)
      .not("tie_id", "is", null);

    if (error) throw error;
    return (data ?? []) as Array<Record<string, unknown>>;
  },

  async getTeamTiesForTeam(teamId: string) {
    const { data, error } = await supabase
      .from('tournament_ties')
      .select('*, team_a:tournament_teams!tournament_ties_team_a_id_fkey(name, short_name), team_b:tournament_teams!tournament_ties_team_b_id_fkey(name, short_name)')
      .or(`team_a_id.eq.${teamId},team_b_id.eq.${teamId}`)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  async resolveTieWithScores(params: {
    tieId: string;
    winnerId: string;
    scoreA?: string;
    scoreB?: string;
    rubberScores: Record<string, { winnerSide: number; score: string }>;
  }): Promise<void> {
    void params;
    throw new Error(
      "Manual tie-result correction is locked. Record or correct each rubber through its audited match flow; " +
      "winner-changing tie corrections require the coordinated tie recalculation RPC.",
    );
  },

  async createTieRpc(params: {
    tournamentId: string;
    tieCode: string;
    teamAId: string | null;
    teamBId: string | null;
    stage: string;
    advancesToTie?: string | null;
    advancesToSlot?: string | null;
  }) {
    const { data: newTieId, error } = await supabase.rpc('create_tie', {
      p_tournament_id: params.tournamentId,
      p_tie_code: params.tieCode,
      p_team_a_id: params.teamAId || null,
      p_team_b_id: params.teamBId || null,
      p_stage: params.stage,
      p_advances_to_tie: params.advancesToTie || null,
      p_advances_to_slot: params.advancesToSlot || null,
    });
    if (error) throw error;
    return newTieId;
  },

  /** Every tournament_ties row of a tournament, unordered. Throws on error. */
  async getTournamentTieRows(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_ties')
      .select('*')
      .eq('tournament_id', tournamentId);
    if (error) throw error;
    return data || [];
  },

  /** Sets only a tie's scheduled_at and returns `{ error }` (updateTieSchedule/updateTournamentTie differ). */
  async setTieScheduledAt(tieId: string, scheduledAt: string | null) {
    const { error } = await supabase
      .from('tournament_ties')
      .update({
        scheduled_at: scheduledAt,
      })
      .eq('id', tieId);
    return { error };
  },

  /** One tie with both team names (lineup console), or null (missing row or error). */
  async getTieWithTeamNames(tieId: string) {
    const { data } = await supabase
      .from('tournament_ties')
      .select('*, team_a:tournament_teams!tournament_ties_team_a_id_fkey(name), team_b:tournament_teams!tournament_ties_team_b_id_fkey(name)')
      .eq('id', tieId)
      .single();
    return data;
  },

  /**
   * A tie's rubbers with all four players (id, full_name, avatar_url, gender)
   * and the revealer, by playing order (nulls last). Throws on error.
   */
  async getTieRubbersWithPlayers(tieId: string) {
    const { data, error } = await supabase
      .from('tournament_matches')
      .select(`
          *,
          player1:players!tournament_matches_player1_id_fkey(id, full_name, avatar_url, gender),
          player2:players!tournament_matches_player2_id_fkey(id, full_name, avatar_url, gender),
          player3:players!tournament_matches_player3_id_fkey(id, full_name, avatar_url, gender),
          player4:players!tournament_matches_player4_id_fkey(id, full_name, avatar_url, gender),
          revealer:players!tournament_matches_revealed_by_fkey(id, full_name)
        `)
      .eq('tie_id', tieId)
      .order('playing_order', { ascending: true, nullsFirst: false });
    if (error) throw error;
    return data;
  },

  /** Ties involving a team with scores and both teams (id, name, short_name, logo_url), oldest first. Returns null on error. */
  async getTeamTiesWithScores(teamId: string) {
    const { data } = await supabase
      .from('tournament_ties')
      .select(`
            id,
            tie_code,
            round_name,
            stage,
            state,
            score_team_a,
            score_team_b,
            winner_team_id,
            created_at,
            team_a:tournament_teams!tournament_ties_team_a_id_fkey(id, name, short_name, logo_url),
            team_b:tournament_teams!tournament_ties_team_b_id_fkey(id, name, short_name, logo_url)
          `)
      .or(`team_a_id.eq.${teamId},team_b_id.eq.${teamId}`)
      .order('created_at', { ascending: true });
    return data;
  },

  /** Rubber summaries (order, status, set scores, player names) of the given ties. Returns null on error. */
  async getTieRubberSummaries(tieIds: string[]) {
    const { data } = await supabase
      .from('tournament_matches')
      .select(`
              id,
              tie_id,
              match_code,
              category,
              rubber_order,
              rubber_label,
              playing_order,
              status,
              winner_side,
              score,
              player1:players!tournament_matches_player1_id_fkey(full_name),
              player2:players!tournament_matches_player2_id_fkey(full_name),
              player3:players!tournament_matches_player3_id_fkey(full_name),
              player4:players!tournament_matches_player4_id_fkey(full_name)
            `)
      .in('tie_id', tieIds);
    return data;
  },
};
