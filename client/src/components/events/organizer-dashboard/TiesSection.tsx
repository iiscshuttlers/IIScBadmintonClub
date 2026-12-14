import type { Dispatch, SetStateAction } from 'react';
import { Button } from '@/components/ui/button';
import { isTieRevealed } from '../organizerTieStatus';
import { BOTTLENECK_LABEL, type Bottleneck, type OrganizerMatch, type OrganizerTie } from './types';
import { ShowAllButton, codeClass, sectionClass } from './shared';

/** The ties list on the Ties view, filtered by the selected attention card. */
export function TiesSection({
  selectedBottleneck,
  setSelectedBottleneck,
  ties,
  displayedTies,
  matches,
  setSelectedTieForConsole,
}: {
  selectedBottleneck: 'ALL' | Bottleneck;
  setSelectedBottleneck: Dispatch<SetStateAction<'ALL' | Bottleneck>>;
  ties: OrganizerTie[];
  displayedTies: OrganizerTie[];
  matches: OrganizerMatch[];
  setSelectedTieForConsole: Dispatch<SetStateAction<OrganizerTie | null>>;
}) {
  return (
    <section className={sectionClass}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-sm font-bold text-foreground">
          {selectedBottleneck === 'ALL' ? 'Ties' : `Ties · ${BOTTLENECK_LABEL[selectedBottleneck]}`}
          <span className="ml-1.5 text-xs font-medium text-muted-foreground">
            · {selectedBottleneck === 'ALL' ? ties.length : `${displayedTies.length} of ${ties.length}`}
          </span>
        </h3>
        {selectedBottleneck !== 'ALL' && <ShowAllButton onClick={() => setSelectedBottleneck('ALL')} />}
      </div>

      {displayedTies.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {selectedBottleneck === 'ALL' ? 'No ties yet.' : 'No ties in this view.'}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {displayedTies.map((tie) => {
            const pending = [
              !tie.lineup_locked_a && (tie.team_a?.short_name || 'Team A'),
              !tie.lineup_locked_b && (tie.team_b?.short_name || 'Team B'),
            ].filter(Boolean) as string[];
            const revealed = isTieRevealed(tie.id, matches);
            const lineup = pending.length > 0
              ? {
                  text: `${pending.length > 1 ? 'Lineups' : 'Lineup'} pending: ${pending.join(', ')}${revealed ? ' · revealed' : ''}`,
                  className: 'text-warning',
                }
              : revealed
                ? { text: 'Lineups revealed', className: 'text-muted-foreground' }
                : tie.state === 'COMPLETED'
                  ? { text: 'Lineups locked · not revealed', className: 'text-muted-foreground' }
                  : { text: 'Locked · ready to reveal', className: 'text-warning' };

            return (
              <li key={tie.id} className="flex items-center gap-3 py-2.5">
                <span className={codeClass} title={tie.tie_code}>{tie.tie_code}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {tie.team_a?.name || 'TBD'} vs {tie.team_b?.name || 'TBD'}
                  </p>
                  <p className={`truncate text-xs ${lineup.className}`}>{lineup.text}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedTieForConsole(tie)}
                  className="h-8 shrink-0 rounded-xl border-border-strong bg-muted text-xs font-bold text-soft hover:bg-muted-strong hover:text-foreground"
                >
                  Manage
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
