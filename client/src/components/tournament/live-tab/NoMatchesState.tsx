import type { LiveSubTab } from "@/lib/tournamentRoutes";
import {
  Trophy,
  Swords,
} from "lucide-react";

interface NoMatchesStateProps {
  activeTournament: any;
  timeFilter: string;
  setActiveSubTab: (sub: LiveSubTab) => void;
}

/** Empty Matches list (a team event points to Ties & Lineups instead). */
export function NoMatchesState({ activeTournament, timeFilter, setActiveSubTab }: NoMatchesStateProps) {
  return (
    <div className="text-center py-12 bg-card rounded-3xl border border-border shadow-sm mt-8 p-6">
      <div className="w-20 h-20 mx-auto bg-muted/80 rounded-3xl flex items-center justify-center mb-4 border border-border">
        {activeTournament?.format_family === "TEAM" ? (
          <Swords className="w-9 h-9 text-primary" />
        ) : (
          <Trophy className="w-9 h-9 text-muted-foreground" />
        )}
      </div>
      <h3 className="text-xl font-black text-soft mb-2">
        {activeTournament?.format_family === "TEAM"
          ? "Team Tournament Fixtures"
          : "No matches yet"}
      </h3>
      <p className="text-muted-foreground font-medium max-w-md mx-auto text-xs sm:text-sm leading-relaxed">
        {activeTournament?.format_family === "TEAM"
          ? "In team tournaments, fixtures and rubbers are organized as team ties. Head-to-head ties, line-ups, and scores are tracked under the Ties & Lineups tab."
          : timeFilter !== "all"
            ? "No matches found for this time filter. Switch time filter to 'All Time' or view the Schedule tab to see unscheduled matches."
            : "No matches found matching your filters. Unscheduled bracket matches will appear once assigned or when filtering by All Time."}
      </p>
      {activeTournament?.format_family === "TEAM" && (
        <div className="mt-5">
          <button
            type="button"
            onClick={() => setActiveSubTab("ties")}
            className="px-5 py-2.5 rounded-2xl bg-primary text-primary-foreground font-black text-xs uppercase tracking-wider hover:bg-primary/90 transition shadow-sm inline-flex items-center gap-2 cursor-pointer"
          >
            <Swords className="w-4 h-4" /> Switch to Ties &amp; Lineups
          </button>
        </div>
      )}
    </div>
  );
}
