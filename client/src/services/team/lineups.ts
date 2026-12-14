import { supabase } from "@/lib/supabase";
import type { TablesInsert } from "@/lib/supabase-types-auto";

/** Tie lineups: entering, locking and auditing lineups, deciders, and lineup notifications. Part of teamService. */
export const teamLineupsApi = {
  async getTieLineupAudits(_tournamentId?: string): Promise<any[]> {
    const { data, error } = await supabase
      .from("tie_lineup_audits")
      .select(`
        *,
        referee:players!tie_lineup_audits_referee_id_fkey(full_name),
        orig_player:players!tie_lineup_audits_original_player_id_fkey(full_name),
        repl_player:players!tie_lineup_audits_replacement_player_id_fkey(full_name)
      `)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return data ?? [];
  },

  async getUserTeamAndPendingLineups(playerId: string): Promise<{ myTeamId: string | null; pendingLineups: number }> {
    const { data: memberTeam } = (await supabase
      .from("tournament_team_members")
      .select("team_id, role, team:tournament_teams(id, captain_id)")
      .eq("player_id", playerId)
      .eq("status", "ACTIVE")
      .limit(1)
      .maybeSingle());

    if (!memberTeam?.team_id) {
      return { myTeamId: null, pendingLineups: 0 };
    }

    const isCap = memberTeam.role === "CAPTAIN" || memberTeam.team?.captain_id === playerId;
    if (!isCap) {
      return { myTeamId: memberTeam.team_id, pendingLineups: 0 };
    }

    const { count } = await supabase
      .from("tournament_ties")
      .select("*", { count: "exact", head: true })
      .or(`team_a_id.eq.${memberTeam.team_id},team_b_id.eq.${memberTeam.team_id}`)
      .neq("state", "COMPLETED")
      .or(`and(team_a_id.eq.${memberTeam.team_id},lineup_locked_a.eq.false),and(team_b_id.eq.${memberTeam.team_id},lineup_locked_b.eq.false)`);

    return { myTeamId: memberTeam.team_id, pendingLineups: count || 0 };
  },

  async getTournamentConfigForLineup(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournaments')
      .select('id, tie_format_config, max_rubbers_per_player, ignore_gender_rules')
      .eq('id', tournamentId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async getTieLineups(tieId: string, side: string) {
    const { data, error } = await supabase
      .from('tie_lineups')
      .select('*')
      .eq('tie_id', tieId)
      .eq('side', side);
    if (error) throw error;
    return data ?? [];
  },

  async getMatchesByTieId(tieId: string) {
    const { data, error } = await supabase
      .from('tournament_matches')
      .select('*')
      .eq('tie_id', tieId);
    if (error) throw error;
    return data || [];
  },

  async saveTieLineups(
    tieId: string,
    side: string,
    inserts: Array<Omit<TablesInsert<"tie_lineups">, "tie_id" | "side" | "submitted_by">>,
  ) {
    const { data: authData } = await supabase.auth.getSession();
    const currentUserId = authData?.session?.user?.id;

    for (const row of inserts) {
      const { error } = await supabase.from('tie_lineups').upsert(
        {
          ...row,
          tie_id: tieId,
          side,
          submitted_by: currentUserId || row.player1_id,
        },
        { onConflict: 'tie_id,side,rubber_order' }
      );
      if (error) throw error;
    }
  },

  async lockTieLineup(tieId: string, side: string) {
    const { error } = await supabase.rpc('lock_tie_lineup', {
      p_tie_id: tieId,
      p_side: side,
    });
    if (error) throw error;
  },

  /** The user's watcher row (id) for a tie, as `{ data, error }`. */
  async getTieWatcher(tieId: string, userId: string) {
    const { data, error } = await supabase
      .from('tie_lineup_watchers')
      .select('id')
      .eq('tie_id', tieId)
      .eq('user_id', userId)
      .maybeSingle();
    return { data, error };
  },

  /** Stops the user's lineup notifications for a tie. Throws on error. */
  async unwatchTie(tieId: string, userId: string): Promise<void> {
    const { error } = await supabase
      .from('tie_lineup_watchers')
      .delete()
      .eq('tie_id', tieId)
      .eq('user_id', userId);
    if (error) throw error;
  },

  /** Subscribes the user to lineup notifications for a tie. Throws on error. */
  async watchTie(tieId: string, userId: string): Promise<void> {
    const { error } = await supabase
      .from('tie_lineup_watchers')
      .insert({
        tie_id: tieId,
        user_id: userId,
      });
    if (error) throw error;
  },

  async submitDeciderLineup(tieId: string, side: string, player1Id: string, player2Id: string | null) {
    const { data, error } = await supabase.rpc('submit_decider_lineup', {
      p_tie_id: tieId,
      p_side: side,
      p_player1_id: player1Id,
      p_player2_id: player2Id,
    });
    if (error) throw error;
    return data;
  },
};
