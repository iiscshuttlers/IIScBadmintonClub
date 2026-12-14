import type { OrganizerDashboardProps } from './organizer-dashboard/types';
import { IndividualEventDashboard } from './organizer-dashboard/IndividualEventDashboard';
import { TeamEventDashboard } from './organizer-dashboard/TeamEventDashboard';

/**
 * The organiser's console: one header, then a small switcher between views so
 * the page stays short. It opens on the view that fits the event's stage
 * (set-up before the draw, Now while matches are being played, the match list
 * once it's over); every view stays one tap away.
 */
export function OrganizerDashboard({ tournamentId, tournament }: OrganizerDashboardProps) {
  const isTeamEvent = tournament?.format_family === 'TEAM';

  return isTeamEvent
    ? <TeamEventDashboard tournamentId={tournamentId} tournament={tournament} />
    : <IndividualEventDashboard tournamentId={tournamentId} tournament={tournament} />;
}
