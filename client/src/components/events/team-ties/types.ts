import type { Tournament } from '@/types/tournament';
import type { teamService } from '@/services/teamService';
import type { TeamMemberWithPlayer, TieWithTeamsAndMatches } from '@/types/teamTie';

/** The team a lineup is entered for, with its tournament (TeamLineupBuilder reads the tie format there). */
export interface LineupTeam {
  id: string;
  name?: string | null;
  tournaments?: Pick<Tournament, 'id'> | null;
}

export type StatusFilter = 'ALL' | 'LIVE' | 'SCHEDULED' | 'UNSCHEDULED';

export interface StatusPill {
  id: StatusFilter;
  label: string;
  count: number;
  isLivePill?: boolean;
}

/** The lineup being entered: tie, team and side, the team's roster, and whether an official enters it on the team's behalf. */
export interface ActiveCaptainLineup {
  tie: TieWithTeamsAndMatches;
  team: LineupTeam;
  side: 'A' | 'B';
  members: TeamMemberWithPlayer[];
  onBehalf?: boolean;
}

/** The viewer's team in this tournament (teamService.getUserCaptainTeam). */
export type UserTeamData = Awaited<ReturnType<typeof teamService.getUserCaptainTeam>>;
