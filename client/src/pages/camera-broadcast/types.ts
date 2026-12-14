export interface MatchData {
  id: string;
  category: string;
  round_name: string;
  team1_label: string;
  team2_label: string;
  player1_id?: string;
  player2_id?: string;
  court_number?: string;
  points_to_win?: number;
  best_of_sets?: number;
  status: string;
  sets_history?: string[];
  score?: string;
  live_score?: {
    t1_points: number;
    t2_points: number;
    t1_sets: number;
    t2_sets: number;
    server: 1 | 2;
    current_set: number;
    is_deuce?: boolean;
    is_match_point?: boolean;
    is_game_point?: boolean;
  };
}
