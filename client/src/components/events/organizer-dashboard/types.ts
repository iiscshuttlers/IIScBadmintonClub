import type { Tournament } from '@/types/tournament';
import type { Tables } from '@/lib/supabase-types-auto';
import type { TieWithTeams } from '@/types/teamTie';
import type { fetchAllTournamentMatchRows } from '@/services/tournamentService';

export interface OrganizerDashboardProps {
  tournamentId: string;
  tournament: Tournament | null | undefined;
}

/**
 * A tie as the organizer view loads it. tournament_ties has no court or
 * reveal columns: courts and reveal state come from the tie's rubbers
 * (see organizerTieStatus).
 */
export type OrganizerTie = TieWithTeams;

/** A rubber row as the organizer view loads it (fetchAllTournamentMatchRows). */
export type OrganizerMatch = Awaited<ReturnType<typeof fetchAllTournamentMatchRows>>[number];

/** An ACTIVE team member with the player's name and gender (no player when every join failed). */
export type OrganizerMember = Pick<Tables<'tournament_team_members'>, 'id' | 'team_id' | 'player_id' | 'role' | 'status'> & {
  player?: Pick<Tables<'players'>, 'id' | 'full_name' | 'gender'> | null;
};

/** Captains are tournament_teams.captain_id or a member with role CAPTAIN. */
export const isCaptainMember = (m: OrganizerMember, playerId: string | null | undefined) =>
  !!playerId && m.player_id === playerId && m.role === 'CAPTAIN';

export type OrganizerTeam = Tables<'tournament_teams'> & { members: OrganizerMember[] };

export type Bottleneck = 'MISSING_LINEUPS' | 'AWAITING_REVEAL' | 'LIVE_TIES' | 'UNASSIGNED_COURTS';

export const BOTTLENECK_LABEL: Record<Bottleneck, string> = {
  MISSING_LINEUPS: 'Missing lineups',
  AWAITING_REVEAL: 'Ready to reveal',
  LIVE_TIES: 'Live',
  UNASSIGNED_COURTS: 'No court',
};
