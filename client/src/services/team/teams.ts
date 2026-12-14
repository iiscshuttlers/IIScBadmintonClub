import { supabase } from "@/lib/supabase";
import { findPlayerByEmail } from "@/services/playerPrivateService";
import { PLAYER_PUBLIC_COLUMNS } from "@/lib/playerColumns";
import type { RosterMemberRow, TeamRosterEntry, TournamentTeam, TournamentTeamMember } from "./types";

/** Teams and their members: listing, creating, editing, rosters and captains. Part of teamService. */
export const teamsApi = {
  async getTournamentTeams(tournamentId: string): Promise<TournamentTeam[]> {
    const { data, error } = await supabase
      .from("tournament_teams")
      .select("*, captain:players!captain_id(full_name)")
      .eq("tournament_id", tournamentId)
      .eq("status", "ACTIVE")
      .order("created_at", { ascending: true });

    if (error) throw error;
    return (data ?? []) as unknown as TournamentTeam[];
  },

  async getTeamsForLiveDisplay(tournamentId: string) {
    const { data, error } = await supabase
      .from("tournament_teams")
      .select("id, tournament_id, name, short_name, pool, seed, captain_id, status")
      .eq("tournament_id", tournamentId)
      .neq("status", "DELETED")
      .order("name", { ascending: true });

    if (error) throw error;
    return data ?? [];
  },

  async getTournamentTeamMembers(tournamentId: string): Promise<TournamentTeamMember[]> {
    const { data, error } = await supabase
      .from("tournament_team_members")
      .select("*, player:players!player_id(id, full_name, gender, is_guest, avatar_url)")
      .eq("tournament_id", tournamentId)
      .eq("status", "ACTIVE");

    if (error) throw error;
    return (data ?? []) as unknown as TournamentTeamMember[];
  },

  async createTeam(
    tournamentId: string,
    name: string,
    shortName: string,
    captainId: string | null = null,
  ): Promise<TournamentTeam> {
    const { data, error } = await supabase
      .from("tournament_teams")
      .insert({
        tournament_id: tournamentId,
        name: name.trim(),
        short_name: shortName.trim().toUpperCase(),
        captain_id: captainId,
        status: "ACTIVE",
      })
      .select()
      .single();

    if (error) throw error;
    return data as unknown as TournamentTeam;
  },

  async deleteTeam(teamId: string): Promise<void> {
    const { error } = await supabase
      .from("tournament_teams")
      .update({ status: "WITHDRAWN" })
      .eq("id", teamId);

    if (error) throw error;
  },

  async addTeamMember(params: {
    tournamentId: string;
    teamId: string;
    playerId: string;
    role?: string;
  }): Promise<TournamentTeamMember> {
    const { data, error } = await supabase
      .from("tournament_team_members")
      .insert({
        tournament_id: params.tournamentId,
        team_id: params.teamId,
        player_id: params.playerId,
        role: params.role || "PLAYER",
        status: "ACTIVE",
      })
      .select()
      .single();

    if (error) throw error;
    return data as unknown as TournamentTeamMember;
  },

  async removeTeamMember(memberId: string): Promise<void> {
    const { error } = await supabase
      .from("tournament_team_members")
      .update({ status: "REMOVED" })
      .eq("id", memberId);

    if (error) throw error;
  },

  async getUserCaptainTeam(tournamentId: string, userId: string) {
    // 1. Check if user is captain in tournament_teams
    const { data: captainTeams } = await supabase
      .from("tournament_teams")
      .select("*, tournaments(*)")
      .eq("tournament_id", tournamentId)
      .eq("captain_id", userId);

    let team = captainTeams && captainTeams[0];
    let isCaptain = !!team;

    // 2. If not found in captain_id, check tournament_team_members
    if (!team) {
      const { data: memberRows } = await supabase
        .from("tournament_team_members")
        .select("*, tournament_teams(*, tournaments(*))")
        .eq("tournament_id", tournamentId)
        .eq("player_id", userId)
        .eq("status", "ACTIVE");
      if (memberRows && memberRows[0]) {
        team = memberRows[0].tournament_teams;
        isCaptain = memberRows[0].role === "CAPTAIN" || team?.captain_id === userId;
      }
    }

    if (!team) return null;

    // Fetch active roster for this team
    const { data: members } = await supabase
      .from("tournament_team_members")
      .select(`*, players!tournament_team_members_player_id_fkey(${PLAYER_PUBLIC_COLUMNS})`)
      .eq("team_id", team.id)
      .eq("status", "ACTIVE");

    return { team, isCaptain, members: members || [] };
  },

  async getTeamStandings(tournamentId: string) {
    const { data, error } = await supabase
      .from("tournament_team_standings")
      .select("*")
      .eq("tournament_id", tournamentId);

    if (error) {
      return [];
    }
    return data ?? [];
  },

  async deleteTeamHard(teamId: string): Promise<void> {
    const { error } = await supabase.from("tournament_teams").delete().eq("id", teamId);
    if (error) throw error;
  },

  async updateTeamCaptain(teamId: string, captainId: string | null): Promise<void> {
    const { error } = await supabase.from("tournament_teams").update({ captain_id: captainId }).eq("id", teamId);
    if (error) throw error;
  },

  async updateTeamPool(teamId: string, pool: string): Promise<void> {
    const { error } = await supabase.from("tournament_teams").update({ pool }).eq("id", teamId);
    if (error) throw error;
  },

  async deleteTeamMembersByTeamId(teamId: string): Promise<void> {
    const { error } = await supabase.from("tournament_team_members").delete().eq("team_id", teamId);
    if (error) throw error;
  },

  async deleteTeamMemberHard(memberId: string): Promise<void> {
    const { error } = await supabase.from("tournament_team_members").delete().eq("id", memberId);
    if (error) throw error;
  },

  async updateTeamMemberRole(memberId: string, role: string): Promise<void> {
    const { error } = await supabase.from("tournament_team_members").update({ role }).eq("id", memberId);
    if (error) throw error;
  },

  async upsertTeamMember(params: {
    teamId: string;
    tournamentId: string;
    playerId: string;
    role: string;
  }): Promise<void> {
    const { error } = await supabase.from("tournament_team_members").upsert(
      {
        team_id: params.teamId,
        tournament_id: params.tournamentId,
        player_id: params.playerId,
        role: params.role,
        status: "ACTIVE",
      },
      { onConflict: "team_id,player_id" }
    );
    if (error) throw error;
  },

  async getTeamRoster(teamId: string): Promise<any[]> {
    const { data, error } = await supabase
      .from("tournament_team_members")
      .select(`*, players!tournament_team_members_player_id_fkey(${PLAYER_PUBLIC_COLUMNS})`)
      .eq("team_id", teamId)
      .eq("status", "ACTIVE");

    if (error) throw error;
    return data ?? [];
  },

  async findExistingTeamByName(tournamentId: string, name: string): Promise<{ id: string } | null> {
    const { data, error } = await supabase
      .from("tournament_teams")
      .select("id")
      .eq("tournament_id", tournamentId)
      .ilike("name", name)
      .maybeSingle();

    if (error) return null;
    return data;
  },

  async createGuestPlayerWithEmail(email: string, fullName: string): Promise<{ id: string }> {
    const { data, error } = await supabase.rpc("create_guest_player_with_email", {
      p_email: email,
      p_full_name: fullName,
    });
    if (error || !data) throw error || new Error("Failed to create guest player with email");
    return data as { id: string };
  },

  async createGuestPlayerByName(fullName: string): Promise<{ id: string }> {
    const { data, error } = await supabase.rpc("create_guest_player", {
      p_full_name: fullName,
      p_gender: null,
    });
    if (error || !data) throw error || new Error("Failed to create guest player");
    return data as { id: string };
  },

  async findPlayersByEmail(cleanEmail: string): Promise<Array<{ id: string; is_guest: boolean | null }>> {
    // Exact address match on the server; returns identity only.
    try {
      const p = await findPlayerByEmail(cleanEmail);
      return p ? [{ id: p.id, is_guest: p.is_guest }] : [];
    } catch {
      return [];
    }
  },

  async getTeamById(teamId: string) {
    const { data, error } = await supabase
      .from('tournament_teams')
      .select('*, tournaments!tournament_teams_tournament_id_fkey(*)')
      .eq('id', teamId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async getTeamRosterWithCaptain(teamId: string, captainId?: string | null) {
    let rawMembers: RosterMemberRow[] = [];
    const { data, error } = await supabase
      .from('tournament_team_members')
      .select(`*, player:players!player_id(${PLAYER_PUBLIC_COLUMNS})`)
      .eq('team_id', teamId);

    if (error) {
      const fallback = await supabase
        .from('tournament_team_members')
        .select(`*, players:players!tournament_team_members_player_id_fkey(${PLAYER_PUBLIC_COLUMNS})`)
        .eq('team_id', teamId);
      if (!fallback.error) {
        rawMembers = (fallback.data || []) as unknown as RosterMemberRow[];
      }
    } else {
      rawMembers = (data || []) as unknown as RosterMemberRow[];
    }

    const list: TeamRosterEntry[] = rawMembers.map((m) => {
      const p = m.player || m.players;
      return { ...m, player: p, players: p };
    });

    if (captainId && !list.some((m) => m.player_id === captainId)) {
      const { data: captainPlayer } = await supabase
        .from('players')
        .select(PLAYER_PUBLIC_COLUMNS)
        .eq('id', captainId)
        .maybeSingle();

      if (captainPlayer) {
        list.unshift({
          id: `captain-${captainPlayer.id}`,
          team_id: teamId,
          player_id: captainPlayer.id,
          role: 'CAPTAIN',
          status: 'ACTIVE',
          is_captain: true,
          player: captainPlayer,
          players: captainPlayer
        });
      }
    }

    return list;
  },

  async createTeamRpc(params: {
    tournamentId: string;
    name: string;
    shortName: string;
    captainEmail: string;
    logoUrl?: string | null;
  }) {
    const player = await findPlayerByEmail(params.captainEmail).catch(() => null);
    if (!player) throw new Error("Captain not found with that email");

    const { error } = await supabase.rpc('create_team', {
      p_tournament_id: params.tournamentId,
      p_name: params.name,
      p_short_name: params.shortName,
      p_logo_url: params.logoUrl ?? null,
      p_captain_id: player.id,
    });
    if (error) throw error;
  },

  /** Every tournament_teams row of a tournament, unordered. Throws on error. */
  async getTournamentTeamRows(tournamentId: string) {
    const { data, error } = await supabase
      .from('tournament_teams')
      .select('*')
      .eq('tournament_id', tournamentId);
    if (error) throw error;
    return data || [];
  },

  /** A team's members (id, role, player_id) with the player card, as `{ data, error }`. */
  async getTeamSquadRoster(teamId: string) {
    const { data, error } = await supabase
      .from('tournament_team_members')
      .select('id, role, player_id, players!tournament_team_members_player_id_fkey(id, full_name, avatar_url, gender)')
      .eq('team_id', teamId);
    return { data, error };
  },

  /** Team detail header (id, name, short_name, pool, captain_id, tournament_id, logo_url), or null (missing row or error). */
  async getTeamDetailRecord(teamId: string) {
    const { data } = await supabase
      .from('tournament_teams')
      .select('id, name, short_name, pool, captain_id, tournament_id, logo_url')
      .eq('id', teamId)
      .maybeSingle();
    return data;
  },

  /** A team's ACTIVE members with the player card (incl. elo_rating). Returns null on error. */
  async getActiveTeamMembersWithCards(teamId: string) {
    const { data } = await supabase
      .from('tournament_team_members')
      .select('id, player_id, role, status, player:players!player_id(id, full_name, gender, is_guest, avatar_url, elo_rating)')
      .eq('team_id', teamId)
      .eq('status', 'ACTIVE');
    return data;
  },
};
