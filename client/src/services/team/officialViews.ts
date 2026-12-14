import { supabase } from "@/lib/supabase";

/** Reads for the organiser, referee and umpire views (dashboards, order of play, assigned rubbers). Part of teamService. */
export const teamOfficialViewsApi = {
  async checkIsOfficial(tournamentId: string, userId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from("tournament_officials")
      .select("role")
      .eq("tournament_id", tournamentId)
      .eq("user_id", userId)
      .in("role", ["ORGANIZER", "REFEREE", "UMPIRE"]);

    if (error) return false;
    return !!data && data.length > 0;
  },

  /** Organizer dashboard: teams that are not DELETED, by name, as `{ data, error }`. */
  async getOrganizerTeams(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_teams')
      .select('*')
      .eq('tournament_id', tournamentId)
      .neq('status', 'DELETED')
      .order('name', { ascending: true });
    return { data, error };
  },

  /** ACTIVE members of a tournament's teams with `player:players!player_id(id, full_name, gender)`, as `{ data, error }`. */
  async getActiveMembersWithPlayer(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_team_members')
      .select('id, team_id, player_id, role, status, player:players!player_id(id, full_name, gender)')
      .eq('tournament_id', tournamentId)
      .eq('status', 'ACTIVE');
    return { data, error };
  },

  /** Same members embedding the player through the explicit FK name (`players:`), as `{ data, error }`. */
  async getActiveMembersWithPlayerFk(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_team_members')
      .select('id, team_id, player_id, role, status, players:players!tournament_team_members_player_id_fkey(id, full_name, gender)')
      .eq('tournament_id', tournamentId)
      .eq('status', 'ACTIVE');
    return { data, error };
  },

  /** Same members without any player embed, as `{ data, error }`. */
  async getActiveMembersBare(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_team_members')
      .select('id, team_id, player_id, role, status')
      .eq('tournament_id', tournamentId)
      .eq('status', 'ACTIVE');
    return { data, error };
  },

  /** Organizer dashboard: a tournament's ties with both teams (name, short_name, captain_id), oldest first. Throws on error. */
  async getOrganizerTies(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_ties')
      .select(`
          *,
          team_a:tournament_teams!tournament_ties_team_a_id_fkey(name, short_name, captain_id),
          team_b:tournament_teams!tournament_ties_team_b_id_fkey(name, short_name, captain_id)
        `)
      .eq('tournament_id', tournamentId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  /** Referee dashboard: a tournament's ties with both teams (id, name, short_name, logo_url), oldest first, as `{ data, error }`. */
  async getRefereeTies(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_ties')
      .select(`
              *,
              team_a:tournament_teams!tournament_ties_team_a_id_fkey(id, name, short_name, logo_url),
              team_b:tournament_teams!tournament_ties_team_b_id_fkey(id, name, short_name, logo_url)
            `)
      .eq('tournament_id', tournamentId)
      .order('created_at', { ascending: true });
    return { data, error };
  },

  /** Order of play: a tournament's ties that are not COMPLETED, by round number, as `{ data, error }`. */
  async getOrderOfPlayTies(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_ties')
      .select(`
          id, tie_code, stage, round_name, round_number, state, scheduled_at,
          team_a:tournament_teams!tournament_ties_team_a_id_fkey(name, short_name),
          team_b:tournament_teams!tournament_ties_team_b_id_fkey(name, short_name)
        `)
      .eq('tournament_id', tournamentId)
      .neq('state', 'COMPLETED')
      .order('round_number', { ascending: true });
    return { data, error };
  },

  /**
   * Umpire tab: ties of the given tournaments that are not COMPLETED, with
   * the tournament name and both team names, oldest first. Returns null on error.
   */
  async getUmpirePendingTies(tournamentIds: string[]) {
    const { data } = await supabase
      .from('tournament_ties')
      .select(`
          *,
          tournament:tournaments(name),
          team_a:tournament_teams!tournament_ties_team_a_id_fkey(name, short_name),
          team_b:tournament_teams!tournament_ties_team_b_id_fkey(name, short_name)
        `)
      .in('tournament_id', tournamentIds)
      .neq('state', 'COMPLETED')
      .order('created_at', { ascending: true });
    return data;
  },

  /**
   * Lineup rows naming `userId` as player1 or player2, with the tie (and both
   * teams) and both players embedded; restricted to the tie's tournament when
   * `tournamentId` is given. Returns `{ data, error }`.
   */
  async getMyAssignedRubbers(userId: string, tournamentId?: string) {
    let query = supabase
      .from('tie_lineups')
      .select(`
          *,
          tie:tournament_ties!tie_lineups_tie_id_fkey(
            id,
            tie_code,
            state,
            scheduled_at,
            court,
            tournament_id,
            team_a:tournament_teams!tournament_ties_team_a_id_fkey(name, short_name),
            team_b:tournament_teams!tournament_ties_team_b_id_fkey(name, short_name)
          ),
          player1:players!tie_lineups_player1_id_fkey(full_name, nickname),
          player2:players!tie_lineups_player2_id_fkey(full_name, nickname)
        `)
      .or(`player1_id.eq.${userId},player2_id.eq.${userId}`);

    if (tournamentId) {
      // filter by tie tournament_id
      query = query.filter('tie.tournament_id', 'eq', tournamentId);
    }

    const { data, error } = await query;
    return { data, error };
  },
};
