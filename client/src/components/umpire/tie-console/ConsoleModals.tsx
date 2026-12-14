import type { UseMutationResult } from '@tanstack/react-query';
import {
  AlertTriangle,
  ShieldAlert,
  Loader2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TeamMemberWithPlayer } from '@/types/teamTie';
import type { ConsoleTie, ModifyingRubber } from './types';

/** Emergency player substitution; needs a reason and both captains' agreement. */
export function EmergencySubstitutionModal({
  tie,
  modifyingRubber,
  setModifyingRubber,
  replacementPlayerId,
  setReplacementPlayerId,
  teamAMembers,
  teamBMembers,
  modificationReason,
  setModificationReason,
  bothCaptainsAgreed,
  setBothCaptainsAgreed,
  isModifying,
  handleEmergencyModify,
}: {
  tie: ConsoleTie;
  modifyingRubber: ModifyingRubber;
  setModifyingRubber: React.Dispatch<React.SetStateAction<ModifyingRubber | null>>;
  replacementPlayerId: string;
  setReplacementPlayerId: React.Dispatch<React.SetStateAction<string>>;
  teamAMembers: TeamMemberWithPlayer[];
  teamBMembers: TeamMemberWithPlayer[];
  modificationReason: string;
  setModificationReason: React.Dispatch<React.SetStateAction<string>>;
  bothCaptainsAgreed: boolean;
  setBothCaptainsAgreed: React.Dispatch<React.SetStateAction<boolean>>;
  isModifying: boolean;
  handleEmergencyModify: () => Promise<void>;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-media/75 backdrop-blur-sm animate-in fade-in">
      <div className="bg-card w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-border shadow-2xl p-5 space-y-4">
        <div>
          <h3 className="font-black text-base flex items-center gap-2 text-danger">
            <AlertTriangle className="w-5 h-5" /> Emergency Player Substitution
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Replacing player in {modifyingRubber.rubber.label} ({modifyingRubber.side === 'A' ? tie.team_a?.name : tie.team_b?.name}). Permitted only in extreme conditions (acute injury/illness) with mandatory consent from both captains.
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-bold text-muted-foreground block mb-1">
              Select Substitute Player (Active Roster)
            </label>
            <select
              value={replacementPlayerId}
              onChange={(e) => setReplacementPlayerId(e.target.value)}
              className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2 text-sm font-bold"
            >
              <option value="">Choose an active roster member</option>
              {(modifyingRubber.side === 'A' ? teamAMembers : teamBMembers).map((m) => (
                <option key={m.player_id} value={m.player_id}>
                  {m.players?.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-muted-foreground block mb-1">
              Reason for Emergency Replacement <span className="text-danger">*</span>
            </label>
            <textarea
              value={modificationReason}
              onChange={(e) => setModificationReason(e.target.value)}
              placeholder="e.g. Player sustained ankle sprain during warm-up; both team captains notified and agreed."
              className="w-full bg-muted border border-border-strong rounded-xl p-3 text-xs font-medium resize-none h-20 outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          {/* Dual Captain Agreement Verification Checkbox */}
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-warning/10 border border-warning/30">
            <input
              type="checkbox"
              id="bothCaptainsAgreed"
              checked={bothCaptainsAgreed}
              onChange={(e) => setBothCaptainsAgreed(e.target.checked)}
              className="mt-0.5 rounded text-primary focus:ring-primary h-4 w-4"
            />
            <label htmlFor="bothCaptainsAgreed" className="text-xs text-warning font-bold leading-snug cursor-pointer">
              Both Captains Agreed: I confirm that both Captain of {tie.team_a?.name || "Team A"} and Captain of {tie.team_b?.name || "Team B"} have formally agreed to this emergency substitution.
            </label>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setModifyingRubber(null);
              setBothCaptainsAgreed(false);
            }}
            disabled={isModifying}
            className="rounded-xl font-bold text-xs"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleEmergencyModify}
            disabled={isModifying || !bothCaptainsAgreed || !replacementPlayerId || !modificationReason.trim()}
            className="rounded-xl font-bold text-xs bg-danger hover:bg-danger/90 text-danger-foreground disabled:opacity-50"
          >
            {isModifying ? "Submitting..." : "Authorize & Log Substitution"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Officials add a sudden-death decider rubber (e.g. XD2 / MS2) to break a tie. */
export function AddDeciderModal({
  setShowAddDeciderModal,
  newDeciderCategory,
  setNewDeciderCategory,
  newDeciderLabel,
  setNewDeciderLabel,
  newDeciderSets,
  setNewDeciderSets,
  newDeciderPoints,
  setNewDeciderPoints,
  addDeciderMutation,
}: {
  setShowAddDeciderModal: React.Dispatch<React.SetStateAction<boolean>>;
  newDeciderCategory: string;
  setNewDeciderCategory: React.Dispatch<React.SetStateAction<string>>;
  newDeciderLabel: string;
  setNewDeciderLabel: React.Dispatch<React.SetStateAction<string>>;
  newDeciderSets: number;
  setNewDeciderSets: React.Dispatch<React.SetStateAction<number>>;
  newDeciderPoints: number;
  setNewDeciderPoints: React.Dispatch<React.SetStateAction<number>>;
  addDeciderMutation: UseMutationResult<any, Error, void, unknown>;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-media/70 backdrop-blur-sm animate-in fade-in">
      <div className="bg-card w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-border p-6 space-y-4 shadow-2xl">
        <div className="flex justify-between items-center pb-2 border-b border-border">
          <h3 className="text-base font-black flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-warning" />
            Add Tiebreaker Decider Rubber
          </h3>
          <button onClick={() => setShowAddDeciderModal(false)} className="p-1 text-muted-foreground hover:text-faint rounded-full">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          Introduce a sudden death decider rubber (e.g. XD2 or MS2) to break a tie. Both captains will submit their lineups for this rubber.
        </p>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-bold text-muted-foreground block mb-1">Category</label>
            <select
              value={newDeciderCategory}
              onChange={(e) => {
                const cat = e.target.value;
                setNewDeciderCategory(cat);
                setNewDeciderLabel(`${cat} 2 (Decider)`);
              }}
              className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2 text-xs font-bold"
            >
              <option value="XD">XD (Mixed Doubles)</option>
              <option value="MS">MS (Men's Singles)</option>
              <option value="WS">WS (Women's Singles)</option>
              <option value="MD">MD (Men's Doubles)</option>
              <option value="WD">WD (Women's Doubles)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-muted-foreground block mb-1">Rubber Label</label>
            <input
              type="text"
              value={newDeciderLabel}
              onChange={(e) => setNewDeciderLabel(e.target.value)}
              className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2 text-xs font-bold"
              placeholder="e.g. XD 2 (Decider)"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-muted-foreground block mb-1">Sets</label>
              <select
                value={newDeciderSets}
                onChange={(e) => setNewDeciderSets(parseInt(e.target.value))}
                className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2 text-xs font-bold"
              >
                <option value={1}>1 Set (Sudden Death)</option>
                <option value={3}>Best of 3 Sets</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-muted-foreground block mb-1">Points to Win</label>
              <select
                value={newDeciderPoints}
                onChange={(e) => setNewDeciderPoints(parseInt(e.target.value))}
                className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2 text-xs font-bold"
              >
                <option value={11}>11 Points (Sprint)</option>
                <option value={15}>15 Points</option>
                <option value={21}>21 Points (Standard)</option>
              </select>
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-3 border-t border-border">
          <Button variant="outline" size="sm" onClick={() => setShowAddDeciderModal(false)} className="rounded-xl font-bold text-xs">
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => addDeciderMutation.mutate()}
            disabled={addDeciderMutation.isPending}
            className="rounded-xl font-bold text-xs bg-warning hover:bg-warning/90 text-warning-foreground flex items-center gap-1.5"
          >
            {addDeciderMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldAlert className="w-3.5 h-3.5" />}
            Add Decider Rubber
          </Button>
        </div>
      </div>
    </div>
  );
}
