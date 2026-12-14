import type { ConsoleTie } from './types';
import { useQuery } from '@tanstack/react-query';
import { umpireService } from '@/services/umpireService';
import type {
  TeamMemberWithPlayer,
  TieLineupAuditWithNames,
  TieLineupWithPlayers,
  TieRubberRow,
} from '@/types/teamTie';

/** The console's reads: both secret lineups, the tie's rubbers, both rosters and the audit trail. */
export function useTieConsoleQueries(tie: ConsoleTie) {
  // Fetch lineups for both sides
  const { data: lineups = [], isLoading: lineupsLoading } = useQuery<TieLineupWithPlayers[]>({
    queryKey: ['tie_lineups_both', tie.id],
    queryFn: () => umpireService.fetchTieLineupsBoth(tie.id),
    enabled: !!tie.id
  });

  // Fetch matches for this tie to see confirmed playing orders and match statuses
  const { data: tieMatches = [] } = useQuery<TieRubberRow[]>({
    queryKey: ['tie_matches', tie.id],
    queryFn: () => umpireService.fetchTieMatches(tie.id),
    enabled: !!tie.id
  });

  // Fetch team rosters for emergency substitutions
  const { data: teamAMembers = [] } = useQuery<TeamMemberWithPlayer[]>({
    queryKey: ['team_members_a', tie.team_a_id],
    queryFn: () => umpireService.fetchTeamMembers(tie.team_a_id),
    enabled: !!tie.team_a_id
  });

  const { data: teamBMembers = [] } = useQuery<TeamMemberWithPlayer[]>({
    queryKey: ['team_members_b', tie.team_b_id],
    queryFn: () => umpireService.fetchTeamMembers(tie.team_b_id),
    enabled: !!tie.team_b_id
  });

  // Fetch audit trail
  const { data: audits = [] } = useQuery<TieLineupAuditWithNames[]>({
    queryKey: ['tie_lineup_audits', tie.id],
    queryFn: () => umpireService.fetchTieLineupAudits(tie.id),
    enabled: !!tie.id
  });

  return { lineups, lineupsLoading, tieMatches, teamAMembers, teamBMembers, audits };
}
