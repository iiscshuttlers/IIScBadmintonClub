import type { Dispatch, SetStateAction } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { tieCourts } from '../organizerTieStatus';
import type { Bottleneck, OrganizerMatch, OrganizerTie } from './types';
import { courtLabel, StatusText, codeClass } from './shared';

const subTabClass = (active: boolean) =>
  `rounded-lg px-2.5 py-1 font-bold transition ${
    active ? 'bg-primary text-primary-foreground' : 'bg-muted text-soft hover:bg-muted-strong'
  }`;

/** Bottleneck drill-down: the ties (or rubbers) behind one attention card. */
export function BottleneckDrillDown({
  selectedBottleneck,
  modalHeading,
  missingLineupsStats,
  courtSubTab,
  setCourtSubTab,
  tiesMissingCourt,
  matchesMissingCourt,
  ties,
  displayedTies,
  matches,
  setShowBottleneckModal,
  setSelectedTieForConsole,
}: {
  selectedBottleneck: Bottleneck;
  modalHeading: Record<Bottleneck, { title: string; text: string }>;
  missingLineupsStats: { bothMissingCount: number; oneMissingCount: number };
  courtSubTab: 'ties' | 'rubbers';
  setCourtSubTab: Dispatch<SetStateAction<'ties' | 'rubbers'>>;
  tiesMissingCourt: OrganizerTie[];
  matchesMissingCourt: OrganizerMatch[];
  ties: OrganizerTie[];
  displayedTies: OrganizerTie[];
  matches: OrganizerMatch[];
  setShowBottleneckModal: Dispatch<SetStateAction<boolean>>;
  setSelectedTieForConsole: Dispatch<SetStateAction<OrganizerTie | null>>;
}) {
  return (
    <div
      className="fixed inset-0 z-[70] bg-background/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-200"
      onClick={() => setShowBottleneckModal(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={modalHeading[selectedBottleneck].title}
        className="max-w-2xl w-full max-h-[85vh] flex flex-col bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-border flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-black text-foreground">{modalHeading[selectedBottleneck].title}</h3>
            <p className="text-xs text-muted-foreground">{modalHeading[selectedBottleneck].text}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowBottleneckModal(false)}
            aria-label="Close"
            className="p-2 -m-1 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {selectedBottleneck === 'MISSING_LINEUPS' && (
          <div className="px-4 py-2 border-b border-border flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground shrink-0">
            <span>Both missing: <strong className="text-danger">{missingLineupsStats.bothMissingCount}</strong></span>
            <span>One missing: <strong className="text-warning">{missingLineupsStats.oneMissingCount}</strong></span>
          </div>
        )}

        {selectedBottleneck === 'UNASSIGNED_COURTS' && (
          <div className="px-4 py-2 border-b border-border flex flex-wrap items-center gap-2 text-xs shrink-0">
            <button type="button" onClick={() => setCourtSubTab('ties')} className={subTabClass(courtSubTab === 'ties')}>
              Ties ({tiesMissingCourt.length})
            </button>
            <button type="button" onClick={() => setCourtSubTab('rubbers')} className={subTabClass(courtSubTab === 'rubbers')}>
              Rubbers ({matchesMissingCourt.length})
            </button>
          </div>
        )}

        <div className="px-4 py-1 overflow-y-auto flex-1">
          {selectedBottleneck === 'UNASSIGNED_COURTS' && courtSubTab === 'rubbers' ? (
            matchesMissingCourt.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">All rubbers have a court.</p>
            ) : (
              <ul className="divide-y divide-border">
                {matchesMissingCourt.map((match) => {
                  const parentTie = ties.find((t) => t.id === match.tie_id);
                  return (
                    <li key={match.id} className="flex items-center gap-3 py-2.5">
                      <span className={codeClass}>
                        {match.match_code || `R${match.match_number || '?'}`}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {match.category || 'Rubber'}
                        </p>
                        {parentTie && (
                          <p className="truncate text-xs text-muted-foreground">
                            {parentTie.team_a?.short_name || parentTie.team_a?.name || 'A'} vs {parentTie.team_b?.short_name || parentTie.team_b?.name || 'B'}
                          </p>
                        )}
                      </div>
                      <StatusText status={match.status} />
                    </li>
                  );
                })}
              </ul>
            )
          ) : displayedTies.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Nothing here right now.</p>
          ) : (
            <ul className="divide-y divide-border">
              {displayedTies.map((tie) => {
                const lockedA = !!tie.lineup_locked_a;
                const lockedB = !!tie.lineup_locked_b;
                const courtVal = tieCourts(tie.id, matches).join(', ');
                const showCourt = (selectedBottleneck === 'LIVE_TIES' || selectedBottleneck === 'UNASSIGNED_COURTS') && courtVal;

                return (
                  <li key={tie.id} className="flex items-center gap-3 py-2.5">
                    <span className={codeClass} title={tie.tie_code || 'TIE'}>{tie.tie_code || 'TIE'}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {tie.team_a?.name || 'Team A'} vs {tie.team_b?.name || 'Team B'}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                        <StatusText status={tie.state || 'SCHEDULED'} />
                        {selectedBottleneck === 'MISSING_LINEUPS' && (
                          <>
                            <span className={lockedA ? 'text-success' : 'text-warning'}>
                              {tie.team_a?.short_name || tie.team_a?.name || 'Team A'}: {lockedA ? 'locked' : 'missing'}
                            </span>
                            <span className={lockedB ? 'text-success' : 'text-warning'}>
                              {tie.team_b?.short_name || tie.team_b?.name || 'Team B'}: {lockedB ? 'locked' : 'missing'}
                            </span>
                          </>
                        )}
                        {showCourt && <span className="text-muted-foreground">{courtLabel(courtVal)}</span>}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        setSelectedTieForConsole(tie);
                        setShowBottleneckModal(false);
                      }}
                      className="h-8 shrink-0 rounded-xl bg-primary text-xs font-bold text-primary-foreground hover:bg-primary/90"
                    >
                      Manage
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
