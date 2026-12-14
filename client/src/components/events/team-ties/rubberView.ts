import { toMatchView, type MatchRow, type MatchView } from '@/lib/matchView';
import type { PlayerNameEmbed } from '@/types/teamTie';

/** What rubberView reads: the match columns (any subset) plus the player embeds. */
export type RubberViewInput = Partial<Omit<MatchRow, 'court_number'>> & {
  court_number?: string | number | null;
  player1?: PlayerNameEmbed | null;
  player2?: PlayerNameEmbed | null;
  player3?: PlayerNameEmbed | null;
  player4?: PlayerNameEmbed | null;
};

/**
 * Rubber-level match view (WP6): status from the `status` column, winners only
 * for completed/walkover, games via parseGames. Sides are the revealed lineup;
 * an unrevealed lineup stays hidden.
 */
export function rubberView(rubber: RubberViewInput, isRevealed: boolean, tournamentId: string): MatchView {
  const isDoubles = rubber.category?.includes('D') || rubber.category?.includes('Doubles');
  const nameOf = (p: PlayerNameEmbed | null | undefined): string | null => p?.full_name || null;
  const sideLabel = (a: PlayerNameEmbed | null | undefined, b: PlayerNameEmbed | null | undefined) =>
    [nameOf(a), isDoubles ? nameOf(b) : null].filter(Boolean).join(' / ') || null;
  const view = toMatchView({
    ...rubber,
    tournament_id: rubber.tournament_id ?? tournamentId,
    court_number: rubber.court_number != null ? String(rubber.court_number) : null,
    team1_label: isRevealed ? sideLabel(rubber.player1, rubber.player3) : 'Hidden lineup',
    team2_label: isRevealed ? sideLabel(rubber.player2, rubber.player4) : 'Hidden lineup',
  } as MatchRow);
  if (!isRevealed) {
    view.sides[0].isTbd = true;
    view.sides[1].isTbd = true;
  }
  return view;
}
