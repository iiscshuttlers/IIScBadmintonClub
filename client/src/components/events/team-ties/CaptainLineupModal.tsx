import type { Dispatch, SetStateAction } from 'react';
import type { ActiveCaptainLineup } from './types';
import {
  X,
  Crown,
  ShieldCheck,
} from 'lucide-react';
import { TeamLineupBuilder } from '@/components/admin/TeamLineupBuilder';

/** Captain lineup builder modal (also used by officials entering a lineup on a team's behalf). */
export function CaptainLineupModal({
  activeCaptainLineupTie,
  setActiveCaptainLineupTie,
}: {
  activeCaptainLineupTie: ActiveCaptainLineup;
  setActiveCaptainLineupTie: Dispatch<SetStateAction<ActiveCaptainLineup | null>>;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-media/80 backdrop-blur-md animate-in fade-in overflow-hidden">
      <div className="bg-card w-full max-w-3xl max-h-[92vh] flex flex-col rounded-3xl border border-border shadow-2xl overflow-hidden">
        <div className="flex justify-between items-center p-4 sm:p-5 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5">
            {activeCaptainLineupTie.onBehalf ? <ShieldCheck className="w-5 h-5 text-warning" /> : <Crown className="w-5 h-5 text-gold" />}
            <div>
              <h3 className="font-black text-sm text-foreground">
                Submit Team Lineup &amp; Playing Order · {activeCaptainLineupTie.tie.tie_code}
              </h3>
              <p className="text-[11px] text-muted-foreground font-bold">
                {activeCaptainLineupTie.team?.name} (Side {activeCaptainLineupTie.side})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveCaptainLineupTie(null)}
            className="p-1.5 rounded-full text-muted-foreground hover:text-soft hover:bg-muted transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto flex-1">
          {activeCaptainLineupTie.onBehalf && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5">
              <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-warning" />
              <p className="text-xs font-bold text-warning">
                Official override — you're entering and locking this lineup on behalf of {activeCaptainLineupTie.team?.name || "the team"}. This action is recorded.
              </p>
            </div>
          )}
          <TeamLineupBuilder
            tie={activeCaptainLineupTie.tie}
            team={activeCaptainLineupTie.team}
            members={activeCaptainLineupTie.members}
            isCaptain={true}
            side={activeCaptainLineupTie.side}
          />
        </div>
      </div>
    </div>
  );
}
