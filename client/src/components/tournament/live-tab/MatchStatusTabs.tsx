import type { ReactNode } from "react";
import { ChipStrip } from "@/components/match/ChipStrip";
import { disciplineOf } from "@/lib/matchView";

type MatchCat = "ALL" | "MS" | "MD" | "XD" | "WS" | "WD";

interface MatchStatusTabsProps {
  upcomingMatches: any[];
  completedMatches: any[];
  matchStatus: "upcoming" | "completed";
  setMatchStatus: (status: "upcoming" | "completed") => void;
  matchCat: MatchCat;
  setMatchCat: (cat: MatchCat) => void;
  renderCard: (match: any, i: number) => ReactNode;
}

/** Upcoming / Completed tabs and discipline chips over the tournament's matches. */
export function MatchStatusTabs({
  upcomingMatches,
  completedMatches,
  matchStatus,
  setMatchStatus,
  matchCat,
  setMatchCat,
  renderCard,
}: MatchStatusTabsProps) {
  return (
    <div className="bg-card rounded-3xl border border-border shadow-sm overflow-hidden transition-all duration-300 mb-6">
      <div className="flex border-b border-border">
        {(["upcoming", "completed"] as const).map(status => (
          <button
            key={status}
            onClick={() => setMatchStatus(status)}
            className={`flex-1 py-4 text-sm font-black capitalize transition-colors ${matchStatus === status
              ? "text-primary border-b-2 border-primary bg-muted/50"
              : "text-muted-foreground hover:text-soft"
              }`}
          >
            {status}
            <span className="ml-2 text-xs text-muted-foreground opacity-70">
              ({status === "upcoming" ? upcomingMatches.length : completedMatches.length})
            </span>
          </button>
        ))}
      </div>
      <div className="p-4 sm:p-5">
        <div className="mb-5">
          <ChipStrip
            label="Discipline"
            options={(["ALL", "MS", "WS", "MD", "WD", "XD"] as const).map((c) => ({ value: c, label: c === "ALL" ? "All" : c }))}
            value={matchCat}
            onChange={(v) => setMatchCat(v as typeof matchCat)}
          />
        </div>
        <div className="space-y-4">
          {(() => {
            const list = matchStatus === "upcoming" ? upcomingMatches : completedMatches;
            // One discipline rule everywhere (category text or match-code prefix).
            const filteredList = list.filter(m => matchCat === "ALL" || disciplineOf(m.category, m.match_code) === matchCat);

            if (filteredList.length === 0) return <div className="text-center py-12 text-sm font-bold text-muted-foreground">No matches found in this section.</div>;
            return filteredList.map((m, i) => renderCard(m, i));
          })()}
        </div>
      </div>
    </div>
  );
}
