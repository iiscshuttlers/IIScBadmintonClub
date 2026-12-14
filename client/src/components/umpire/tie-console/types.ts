import type { Tournament } from '@/types/tournament';
import type { TieFormatRubber, TieLineupWithPlayers, TieRubberRow, TieWithTeams } from '@/types/teamTie';

/** The tie fields the console reads; callers pass ties from several queries. */
export type ConsoleTie = Pick<TieWithTeams, 'id'> &
  Partial<Pick<TieWithTeams,
    'tie_code' | 'stage' | 'state' | 'team_a_id' | 'team_b_id' | 'lineup_locked_a' | 'lineup_locked_b' | 'team_a' | 'team_b'
  >>;

/** The tournament fields the console reads (tie format and lineup repeat rules). */
export type ConsoleTournament = Partial<Pick<Tournament, 'id' | 'max_rubbers_per_player' | 'ignore_gender_rules'>> & {
  tie_format_config?: unknown;
};

/** The rubber slot an official is substituting a player in. */
export type ModifyingRubber = {
  rubber: TieFormatRubber;
  side: 'A' | 'B';
  pos: 1 | 2;
};

/** One rubber with both sides' lineups, proposed orders and reveal state. */
export interface RubberComparisonItem {
  rubber: TieFormatRubber;
  lineupA: TieLineupWithPlayers | undefined;
  lineupB: TieLineupWithPlayers | undefined;
  match: TieRubberRow | undefined;
  orderA: number;
  orderB: number;
  matchOrder: number;
  isDiscrepant: boolean;
  isRevealed: boolean;
}
