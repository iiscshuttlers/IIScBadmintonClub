export interface TeamParticipant {
  id: string;
  name: string;
  short_name: string;
  seed?: number | null;
  pool?: string | null;
  logo_url?: string | null;
}

export interface GeneratedTie {
  tie_code: string;
  stage: 'POOL' | 'KNOCKOUT';
  round_name: string;
  round_number: number;
  pool?: string | null;
  team_a_id: string | null;
  team_b_id: string | null;
  team_a_label?: string;
  team_b_label?: string;
  state: 'SCHEDULED';
  advances_to_tie_code?: string | null;
  advances_to_slot?: 'A' | 'B' | null;
  loser_advances_to_tie_code?: string | null;
  loser_advances_to_slot?: 'A' | 'B' | null;
}

export type PoolAssignmentMethod = 'SEEDED_SNAKE' | 'RANDOM' | 'MANUAL';

export type PlayoffFormat = 'KNOCKOUT' | 'CHAMPIONSHIP_POOL' | 'CHAMPIONSHIP_POOL_PLUS_FINAL';

export interface PoolConfig {
  numPools: number;
  assignmentMethod: PoolAssignmentMethod;
  manualAssignments?: Record<string, string>; // teamId -> pool letter ('A', 'B', etc.)
  advancingPerPool: number; // 1, 2, 3, 4 teams advancing
  playoffFormat?: PlayoffFormat;
  includeThirdPlaceMatch: boolean;
}

export interface KnockoutConfig {
  includeThirdPlaceMatch: boolean;
}
