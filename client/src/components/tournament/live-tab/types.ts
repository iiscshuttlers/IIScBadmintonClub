import type { ReactNode } from "react";
import type { TournamentPanel, TournamentTab } from "@/lib/tournamentRoutes";

/**
 * Canonical tournament page mode (WP5). The tournament is fixed by the route
 * and is never substituted; tab state lives in the URL path, not `?subtab=`.
 */
export interface LiveTabRoute {
  tournament: any;
  /** Date-aware lifecycle status used to decide whether Live is offered. */
  lifecycle: string;
  tab: TournamentTab;
  panel: TournamentPanel | null;
  navigate: (to: { tab: TournamentTab; panel: TournamentPanel | null }) => void;
  /** Rendered between the tab bar and the tab content (e.g. winners on Results). */
  beforeContent?: ReactNode;
}

export interface LiveTabProps {
  embedded?: boolean;
  route?: LiveTabRoute;
}
