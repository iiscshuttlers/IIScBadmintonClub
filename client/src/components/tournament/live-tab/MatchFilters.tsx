import type { Dispatch, SetStateAction } from "react";
import type { useFeedMatches } from "@/hooks/useFeedMatches";
import type { LiveTabRoute } from "./types";
import {
  Search,
  ChevronDown,
} from "lucide-react";
import { ChipStrip } from "@/components/match/ChipStrip";

type FeedMatches = ReturnType<typeof useFeedMatches>;

interface MatchFiltersProps {
  searchQuery: FeedMatches["searchQuery"];
  setSearchQuery: FeedMatches["setSearchQuery"];
  route?: LiveTabRoute;
  tournamentFilter: FeedMatches["tournamentFilter"];
  setTournamentFilter: FeedMatches["setTournamentFilter"];
  tournaments: any[];
  setActiveTournament: Dispatch<SetStateAction<any>>;
  timeFilter: FeedMatches["timeFilter"];
  setTimeFilter: FeedMatches["setTimeFilter"];
}

/** Search box, tournament picker (query-string mode only) and time-range chips above the matches. */
export function MatchFilters({
  searchQuery,
  setSearchQuery,
  route,
  tournamentFilter,
  setTournamentFilter,
  tournaments,
  setActiveTournament,
  timeFilter,
  setTimeFilter,
}: MatchFiltersProps) {
  return (
    <>
      <div className="mb-3 relative w-full">
        <Search className="w-4 h-4 text-muted-foreground absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          placeholder="Search matches, players, formats..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-card text-foreground text-sm font-bold rounded-2xl pl-11 pr-4 py-3 outline-none border border-border focus:ring-2 focus:ring-primary shadow-sm placeholder:text-muted-foreground"
        />
      </div>

      <div className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-card p-2.5 rounded-2xl border border-border shadow-sm">
        {!route && <div className="flex w-full sm:flex-1 relative">
          <select
            value={tournamentFilter}
            onChange={(e) => {
              const val = e.target.value;
              setTournamentFilter(val);
              if (val !== "all") {
                const match = tournaments.find(t => t.id === val);
                if (match) {
                  setActiveTournament(match);
                  const url = new URL(window.location.href);
                  url.searchParams.set("id", val);
                  window.history.replaceState({}, "", url.toString());
                }
              } else {
                const url = new URL(window.location.href);
                url.searchParams.delete("id");
                window.history.replaceState({}, "", url.toString());
              }
            }}
            className="appearance-none bg-muted text-soft text-sm font-bold rounded-xl pl-3 pr-8 py-2 outline-none border-none focus:ring-2 focus:ring-primary cursor-pointer w-full"
          >
            <option value="all">All Tournaments</option>
            {tournaments.map(t => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.format_family === "TEAM" ? "Team" : "Open"}{t.status ? `, ${t.status}` : ""})
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>}

        {/* One-tap time range (Match Centre style); disciplines are the chips below. */}
        <div className="w-full sm:w-auto sm:pl-4 sm:border-l sm:border-border-strong min-w-0">
          <ChipStrip
            label="Time"
            options={[
              { value: "all", label: "All time" },
              { value: "today", label: "Today" },
              { value: "week", label: "This week" },
              { value: "month", label: "This month" },
            ]}
            value={timeFilter}
            onChange={(v) => setTimeFilter(v as typeof timeFilter)}
          />
        </div>
      </div>
    </>
  );
}
