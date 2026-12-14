import type { Tables } from "@/lib/supabase-types-auto";

/** Public player columns (PLAYER_PUBLIC_COLUMNS) embedded in a roster row. */
export type RosterPlayer = Partial<Tables<"players">>;

/** A tournament_team_members row with its player embedded (under both `player` and `players`). */
export type RosterMemberRow = Tables<"tournament_team_members"> & {
  player?: RosterPlayer | null;
  players?: RosterPlayer | null;
};

/** One entry of getTeamRosterWithCaptain; the captain may be a synthetic entry. */
export type TeamRosterEntry = Partial<Tables<"tournament_team_members">> & {
  id: string;
  team_id: string;
  player_id: string;
  role: string;
  status: string;
  is_captain?: boolean;
  player: RosterPlayer | null;
  players: RosterPlayer | null;
};

export interface TournamentTeam {
  id: string;
  tournament_id: string;
  name: string;
  short_name: string;
  captain_id: string | null;
  status: string;
  logo_url?: string | null;
  created_at: string;
  captain?: { full_name: string } | null;
}

export interface TournamentTeamMember {
  id: string;
  tournament_id: string;
  team_id: string;
  player_id: string;
  role: string;
  status: string;
  player?: {
    id: string;
    full_name: string;
    email: string | null;
    gender?: string | null;
    is_guest: boolean | null;
    avatar_url?: string | null;
  };
}

export interface TournamentTie {
  id: string;
  tournament_id: string;
  tie_code: string;
  stage: string;
  team_a_id: string;
  team_b_id: string;
  winner_team_id: string | null;
  score_a: number | null;
  score_b: number | null;
  status: string;
  court: string | null;
  scheduled_at: string | null;
  advances_to: string | null;
  advances_slot: string | null;
  created_at: string;
  team_a?: { id: string; name: string; short_name: string; logo_url?: string | null };
  team_b?: { id: string; name: string; short_name: string; logo_url?: string | null };
  matches?: Array<{ id: string; status: string; court_number?: number }>;
}
