import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchAllTournamentMatchRows } from '@/services/tournamentService';
import { teamService } from '@/services/teamService';
import { isCaptainMember, type OrganizerMember, type OrganizerTeam, type OrganizerTie } from './types';

/**
 * The team dashboard's data: ties, rubbers and teams (each polled every 15s),
 * with teams sorted for the viewer.
 */
export function useOrganizerTeamData(
  tournamentId: string,
  currentUserId: string | undefined,
  currentPlayerId: string | undefined,
) {
  // 1. Fetch ties
  const { data: ties = [], isLoading: tiesLoading, refetch: refetchTies } = useQuery<OrganizerTie[]>({
    queryKey: ['organizer_ties', tournamentId],
    queryFn: async () => {
      const data = await teamService.getOrganizerTies(tournamentId);
      return data || [];
    },
    enabled: !!tournamentId,
    refetchInterval: 15000
  });

  // 2. Fetch matches (for schedule/court inspection)
  const { data: matches = [], isLoading: matchesLoading, refetch: refetchMatches } = useQuery({
    queryKey: ['organizer_matches', tournamentId],
    queryFn: async () => {
      const data = await fetchAllTournamentMatchRows(tournamentId);
      return data || [];
    },
    enabled: !!tournamentId,
    refetchInterval: 15000
  });

  // 3. Fetch teams and member counts
  const { data: rawTeams = [], refetch: refetchTeams } = useQuery<OrganizerTeam[]>({
    queryKey: ['organizer_teams', tournamentId],
    queryFn: async () => {
      // 1. Fetch valid teams
      const { data: teamsData, error: teamsError } = await teamService.getOrganizerTeams(tournamentId);

      if (teamsError) {
        console.error('Error fetching organizer teams:', teamsError);
        throw teamsError;
      }

      const teamList = teamsData || [];
      if (teamList.length === 0) return [];

      // 2. Fetch members with joined player info
      const { data: rawMembers, error: membersError } = await teamService.getActiveMembersWithPlayer(tournamentId);

      let memberList: OrganizerMember[] = [];
      if (membersError) {
        // Fallback with explicit FK constraint name
        const fallback = await teamService.getActiveMembersWithPlayerFk(tournamentId);

        if (!fallback.error && fallback.data) {
          memberList = fallback.data.map((m) => ({
            ...m,
            player: m.players
          }));
        } else {
          // If relationship join completely fails, fetch members without join
          const bareMembers = await teamService.getActiveMembersBare(tournamentId);
          memberList = bareMembers.data || [];
        }
      } else {
        memberList = rawMembers || [];
      }

      // Group members by team_id
      const membersByTeam: Record<string, OrganizerMember[]> = {};
      for (const t of teamList) {
        membersByTeam[t.id] = [];
      }
      for (const m of memberList) {
        if (membersByTeam[m.team_id]) {
          membersByTeam[m.team_id].push(m);
        }
      }

      // Merge members into team objects
      return teamList.map(t => ({
        ...t,
        members: membersByTeam[t.id] || []
      }));
    },
    enabled: !!tournamentId,
    refetchInterval: 15000
  });

  // Sort teams: Captain's team first, then incomplete rosters, then alphabetical
  const teams = useMemo(() => {
    return [...rawTeams].sort((a, b) => {
      const isCaptainA = (a.captain_id && (a.captain_id === currentUserId || a.captain_id === currentPlayerId)) ||
        a.members?.some((m) => isCaptainMember(m, currentPlayerId));
      const isCaptainB = (b.captain_id && (b.captain_id === currentUserId || b.captain_id === currentPlayerId)) ||
        b.members?.some((m) => isCaptainMember(m, currentPlayerId));

      if (isCaptainA && !isCaptainB) return -1;
      if (!isCaptainA && isCaptainB) return 1;

      // Also prioritize any team user is a member of
      const isMemberA = !!currentPlayerId && a.members?.some((m) => m.player_id === currentPlayerId);
      const isMemberB = !!currentPlayerId && b.members?.some((m) => m.player_id === currentPlayerId);
      if (isMemberA && !isMemberB) return -1;
      if (!isMemberA && isMemberB) return 1;

      // Then sort by pool and name
      if (a.pool && b.pool && a.pool !== b.pool) {
        return a.pool.localeCompare(b.pool);
      }
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [rawTeams, currentUserId, currentPlayerId]);

  return { ties, tiesLoading, refetchTies, matches, matchesLoading, refetchMatches, refetchTeams, teams };
}
