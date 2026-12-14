import type { PublishedSeeds } from "@/lib/seeding";

export interface BracketMatch {
  id: string;
  match_code: string;
  round: number;
  round_name: string | null;
  match_number: number;
  team1_label: string | null;
  team2_label: string | null;
  winner_side: 1 | 2 | null;
  score: string | null;
  sets_history: string[] | null;
  status: string;
  court_number?: string | null;
  /** Side 1 = player1 (+ player3 partner), side 2 = player2 (+ player4). Used for seed marks. */
  player1_id?: string | null;
  player2_id?: string | null;
  player3_id?: string | null;
  player4_id?: string | null;
}

export interface BracketVisualProps {
  matches: BracketMatch[];
  rounds: number[];
  enablePathHighlight?: boolean;
  onExportExcel?: () => void;
  tournamentName?: string;
  category?: string;
  /** Published seeds of this category (lib/seeding); shown as [n] after the name. */
  seeds?: PublishedSeeds | null;
}

export interface BracketVisualInnerProps extends BracketVisualProps {
  /**
   * Every match of the category, for the player roadmap and search, when the
   * tree only draws part of it (a repechage draw's knockout).
   */
  journeyMatches?: BracketMatch[];
  /** Open this player's roadmap (bumping `n` re-opens the same name). */
  focusRequest?: { name: string; n: number } | null;
}
