import type { Dispatch, SetStateAction } from 'react';
import type { TieWithTeamsAndMatches } from '@/types/teamTie';
import type { StatusFilter, StatusPill } from './types';
import { CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Filter bar (All, Live, Scheduled, Unscheduled) with a count per status. */
export function StatusFilterBar({
  ties,
  isTieLive,
  isTieScheduled,
  statusFilter,
  setStatusFilter,
  filteredTies,
}: {
  ties: TieWithTeamsAndMatches[];
  isTieLive: (t: TieWithTeamsAndMatches) => boolean;
  isTieScheduled: (t: TieWithTeamsAndMatches) => boolean;
  statusFilter: StatusFilter;
  setStatusFilter: Dispatch<SetStateAction<StatusFilter>>;
  filteredTies: TieWithTeamsAndMatches[];
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card/60 backdrop-blur-md p-3 sm:p-4 rounded-3xl border border-border shadow-sm">
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground mr-1 flex items-center gap-1">
          <CalendarClock className="w-3.5 h-3.5 text-primary" /> Schedule
        </span>
        {(
          [
            { id: 'ALL', label: 'All', count: ties.length },
            { id: 'LIVE', label: 'Live', count: ties.filter(isTieLive).length, isLivePill: true },
            { id: 'SCHEDULED', label: 'Scheduled', count: ties.filter((t) => isTieScheduled(t) && !isTieLive(t) && t.state !== 'COMPLETED').length },
            { id: 'UNSCHEDULED', label: 'Unscheduled', count: ties.filter((t) => !isTieScheduled(t) && !isTieLive(t) && t.state !== 'COMPLETED').length },
          ] as const
        ).map(({ id, label, count, isLivePill }: StatusPill) => {
          const isActive = statusFilter === id;
          return (
            <Button
              key={id}
              size="pill"
              variant="tab"
              onClick={() => setStatusFilter(id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all duration-150 flex items-center gap-1.5 ${
                isActive
                  ? isLivePill
                    ? 'bg-danger text-danger-foreground shadow-md shadow-danger/20 scale-[1.02]'
                    : 'bg-primary text-primary-foreground shadow-md shadow-primary/20 scale-[1.02]'
                  : 'bg-muted text-soft hover:bg-muted-strong'
              }`}
            >
              {isLivePill && (
                <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-current animate-ping' : 'bg-live'}`} />
              )}
              <span>{label}</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                isActive ? 'bg-current/15 text-current' : 'bg-muted-strong text-current'
              }`}>
                {count}
              </span>
            </Button>
          );
        })}
      </div>

      <div className="text-xs text-muted-foreground font-bold self-end sm:self-center">
        Showing {filteredTies.length} of {ties.length} Ties
      </div>
    </div>
  );
}
