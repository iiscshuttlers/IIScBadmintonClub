import { supabase } from "@/lib/supabase";

/** Team invites and joining: invite responses, invite tokens and member RPCs. Part of teamService. */
export const teamInvitesApi = {
  async respondTeamInvite(memberId: string, accept: boolean): Promise<void> {
    const { error } = await supabase.rpc('respond_team_invite', {
      p_member_id: memberId,
      p_accept: accept,
    });
    if (error) throw error;
  },

  async removeTeamMemberRpc(memberId: string): Promise<void> {
    const { error } = await supabase.rpc('remove_team_member', {
      p_member_id: memberId,
    });
    if (error) throw error;
  },

  async inviteTeamMemberRpc(teamId: string, playerId: string): Promise<void> {
    const { error } = await supabase.rpc('invite_team_member', {
      p_team_id: teamId,
      p_player_id: playerId,
    });
    if (error) throw error;
  },

  // The invite token is private (team_invite_tokens): team staff, managers,
  // officials and admins get it here; anyone else gets null.
  async getTeamInviteToken(teamId: string): Promise<string | null> {
    const { data, error } = await supabase.rpc('get_team_invite_token', {
      p_team_id: teamId,
    });
    if (error) return null;
    return (data as string | null) ?? null;
  },

  async generateNewTeamInviteToken(teamId: string): Promise<string> {
    const { data, error } = await supabase.rpc('generate_new_team_invite_token', {
      p_team_id: teamId,
    });
    if (error) throw error;
    return data as string;
  },

  async getTeamByInviteToken(token: string) {
    const { data, error } = await supabase.rpc('get_team_by_invite_token', {
      p_token: token,
    });
    if (error) throw error;
    return data as {
      team_id: string;
      team_name: string;
      short_name: string;
      tournament_id: string;
      tournament_name: string;
      captain_name: string;
      captain_avatar: string | null;
      active_members: number;
      max_roster: number;
      is_full: boolean;
    };
  },

  async joinTeamByToken(token: string) {
    const { data, error } = await supabase.rpc('join_team_by_token', {
      p_token: token,
    });
    if (error) throw error;
    return data as { success: boolean; message: string; team_id?: string };
  },
};
