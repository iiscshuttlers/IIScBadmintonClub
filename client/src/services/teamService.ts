import { teamsApi } from "./team/teams";
import { teamInvitesApi } from "./team/invites";
import { teamTiesApi } from "./team/ties";
import { teamLineupsApi } from "./team/lineups";
import { teamOfficialViewsApi } from "./team/officialViews";
export type { TeamRosterEntry, TournamentTeam, TournamentTeamMember, TournamentTie } from "./team/types";

export const teamService = {
  ...teamsApi,
  ...teamInvitesApi,
  ...teamTiesApi,
  ...teamLineupsApi,
  ...teamOfficialViewsApi,
};
