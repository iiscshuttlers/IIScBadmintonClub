import type { TournamentReadiness } from "@/hooks/queries/useCheckins";
import {
  Loader2,
  CalendarDays,
  Flag,
  X,
  ClipboardEdit,
} from "lucide-react";
import { TieUmpireConsole } from "../TieUmpireConsole";
import {
  WalkoverCheckinRecord,
  walkoverHint,
} from "@/components/checkin/OfficialBoard";
import {
  describeMatchRules,
  directScorePreview,
} from "../umpireTournamentLogic";
import { matchRules } from "@/lib/badmintonScore";
import { friendlySlotLabel } from "@/lib/slotLabel";
import type { TournamentMatchForUmpire } from "./types";

export function RescheduleModal({
  rescheduleFor,
  rescheduleAt,
  setRescheduleAt,
  rescheduleCourt,
  setRescheduleCourt,
  rescheduleReason,
  setRescheduleReason,
  allMatches,
  savingReschedule,
  saveReschedule,
  setRescheduleFor,
}: {
  rescheduleFor: TournamentMatchForUmpire;
  rescheduleAt: string;
  setRescheduleAt: React.Dispatch<React.SetStateAction<string>>;
  rescheduleCourt: string;
  setRescheduleCourt: React.Dispatch<React.SetStateAction<string>>;
  rescheduleReason: string;
  setRescheduleReason: React.Dispatch<React.SetStateAction<string>>;
  allMatches: TournamentMatchForUmpire[];
  savingReschedule: boolean;
  saveReschedule: () => Promise<void>;
  setRescheduleFor: React.Dispatch<React.SetStateAction<TournamentMatchForUmpire | null>>;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-media/80 backdrop-blur-sm p-4">
      <div className="bg-card border border-border-strong rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-4">
        <div className="text-center space-y-1">
          <CalendarDays className="w-10 h-10 text-info mx-auto" />
          <h2 className="text-lg font-black text-foreground uppercase tracking-wider">Reschedule</h2>
          <p className="text-xs text-muted-foreground">
            {rescheduleFor.match_code} · {friendlySlotLabel(rescheduleFor.team1_label ?? "TBD")} vs {friendlySlotLabel(rescheduleFor.team2_label ?? "TBD")}
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="reschedule-at" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Date &amp; time
          </label>
          <input
            id="reschedule-at"
            type="datetime-local"
            value={rescheduleAt}
            onChange={(e) => setRescheduleAt(e.target.value)}
            className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-info transition"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="reschedule-court" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Court <span className="normal-case tracking-normal font-bold text-muted-foreground">(leave blank to unassign)</span>
          </label>
          <input
            id="reschedule-court"
            list="umpire-court-options"
            value={rescheduleCourt}
            onChange={(e) => setRescheduleCourt(e.target.value)}
            placeholder="e.g. C3"
            className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-info transition"
          />
          <datalist id="umpire-court-options">
            {[...new Set(allMatches.map((m) => m.court_number).filter(Boolean) as string[])]
              .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
              .map((c) => <option key={c} value={c} />)}
          </datalist>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="reschedule-reason" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Reason
          </label>
          <textarea
            id="reschedule-reason"
            value={rescheduleReason}
            onChange={(e) => setRescheduleReason(e.target.value)}
            placeholder="e.g. Court overrun moved this match to the next available slot"
            className="w-full min-h-[72px] bg-muted border border-border-strong rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-info transition"
          />
        </div>

        <p className="text-[10px] text-muted-foreground leading-relaxed">
          Players are reminded again for the new slot.
        </p>

        <button
          disabled={savingReschedule || !rescheduleReason.trim()}
          onClick={saveReschedule}
          className="w-full py-3 px-4 rounded-xl bg-info hover:bg-info/90 text-info-foreground font-black text-sm uppercase tracking-wider transition disabled:opacity-50 flex items-center justify-center gap-2">
          {savingReschedule ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarDays className="w-4 h-4" />}
          {savingReschedule ? "Saving..." : "Save New Slot"}
        </button>

        <button
          disabled={savingReschedule}
          onClick={() => setRescheduleFor(null)}
          className="w-full py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground transition disabled:opacity-50">
          Cancel
        </button>
      </div>
    </div>
  );
}

export function WalkoverModal({
  walkoverFor,
  readiness,
  readinessMatch,
  savingWalkover,
  recordWalkover,
  setWalkoverFor,
}: {
  walkoverFor: TournamentMatchForUmpire;
  readiness: TournamentReadiness;
  readinessMatch: (id: string | undefined) => TournamentReadiness["matches"][number] | null;
  savingWalkover: boolean;
  recordWalkover: (m: TournamentMatchForUmpire, winnerSide: 0 | 1 | 2) => Promise<void>;
  setWalkoverFor: React.Dispatch<React.SetStateAction<TournamentMatchForUmpire | null>>;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-media/80 backdrop-blur-sm p-4">
      <div className="bg-card border border-border-strong rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-4">
        <div className="text-center space-y-1">
          <Flag className="w-10 h-10 text-warning mx-auto" />
          <h2 className="text-lg font-black text-foreground uppercase tracking-wider">Record Walkover</h2>
          <p className="text-xs text-muted-foreground">Who turned up? The team you pick advances.</p>
        </div>

        {readinessMatch(walkoverFor.id) && (
          <WalkoverCheckinRecord data={readiness} match={readinessMatch(walkoverFor.id)!} />
        )}

        {([1, 2] as const).map((side) => (
          <button key={side}
            disabled={savingWalkover}
            onClick={() => recordWalkover(walkoverFor, side)}
            className="w-full py-3 px-4 rounded-xl bg-muted border border-border-strong hover:border-warning text-foreground font-bold text-sm transition disabled:opacity-50 text-left">
            <span className="flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Team {side} advances
              {readinessMatch(walkoverFor.id) && walkoverHint(readiness, readinessMatch(walkoverFor.id)!) === side && (
                <span className="text-primary">Matches the record</span>
              )}
            </span>
            {(side === 1 ? walkoverFor.team1_label : walkoverFor.team2_label) ?? `Team ${side}`}
          </button>
        ))}

        <button
          disabled={savingWalkover}
          onClick={() => recordWalkover(walkoverFor, 0)}
          className="w-full py-3 px-4 rounded-xl bg-[color-mix(in_srgb,var(--danger)_15%,transparent)] border border-danger/50 text-danger font-bold text-sm transition disabled:opacity-50">
          Neither turned up (double walkover)
        </button>

        <button
          disabled={savingWalkover}
          onClick={() => setWalkoverFor(null)}
          className="w-full py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground transition disabled:opacity-50">
          Cancel
        </button>
      </div>
    </div>
  );
}

export function DirectScoreModal({
  directScoreFor,
  directSets,
  setDirectSets,
  savingDirectScore,
  submitDirectScore,
  setDirectScoreFor,
}: {
  directScoreFor: TournamentMatchForUmpire;
  directSets: { t1: string; t2: string }[];
  setDirectSets: React.Dispatch<React.SetStateAction<{ t1: string; t2: string }[]>>;
  savingDirectScore: boolean;
  submitDirectScore: () => Promise<void>;
  setDirectScoreFor: React.Dispatch<React.SetStateAction<TournamentMatchForUmpire | null>>;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-media/80 backdrop-blur-sm p-4">
      <div className="bg-card border border-border-strong rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-4">
        <div className="text-center space-y-1">
          <ClipboardEdit className="w-10 h-10 text-success mx-auto" />
          <h2 className="text-lg font-black text-foreground uppercase tracking-wider">Submit Score</h2>
          <p className="text-xs text-muted-foreground">
            {directScoreFor.match_code} · {friendlySlotLabel(directScoreFor.team1_label ?? "TBD")} vs {friendlySlotLabel(directScoreFor.team2_label ?? "TBD")}
          </p>
          <p className="text-[11px] font-bold text-soft">{describeMatchRules(matchRules(directScoreFor))}</p>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-center text-[10px] font-black uppercase tracking-widest text-muted-foreground px-1">
            <span className="truncate">{friendlySlotLabel(directScoreFor.team1_label ?? "Team 1")}</span>
            <span />
            <span className="truncate text-right">{friendlySlotLabel(directScoreFor.team2_label ?? "Team 2")}</span>
          </div>

          {directSets.map((set, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto_1fr] gap-2 items-center">
              <input
                type="number"
                min={0}
                value={set.t1}
                onChange={(e) => {
                  const next = [...directSets];
                  next[i] = { ...next[i], t1: e.target.value };
                  setDirectSets(next);
                }}
                placeholder="0"
                className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2.5 text-center text-sm text-foreground font-bold outline-none focus:border-success transition"
              />
              <span className="text-[10px] font-black text-muted-foreground">Game {i + 1}</span>
              <input
                type="number"
                min={0}
                value={set.t2}
                onChange={(e) => {
                  const next = [...directSets];
                  next[i] = { ...next[i], t2: e.target.value };
                  setDirectSets(next);
                }}
                placeholder="0"
                className="w-full bg-muted border border-border-strong rounded-xl px-3 py-2.5 text-center text-sm text-foreground font-bold outline-none focus:border-success transition"
              />
            </div>
          ))}
        </div>

        {(() => {
          const { leader, t1Wins, t2Wins, show } = directScorePreview(directSets, matchRules(directScoreFor));
          const winner = leader === 1 ? directScoreFor.team1_label : leader === 2 ? directScoreFor.team2_label : null;
          if (!winner || !show) return null;
          return (
            <div className="text-center text-xs text-success font-bold bg-success/10 border border-success/30 rounded-xl py-2">
              Winner: {winner} ({t1Wins}-{t2Wins} in games)
            </div>
          );
        })()}

        <button
          disabled={savingDirectScore}
          onClick={submitDirectScore}
          className="w-full py-3 px-4 rounded-xl bg-success hover:bg-success/90 text-success-foreground font-black text-sm uppercase tracking-wider transition disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {savingDirectScore ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardEdit className="w-4 h-4" />}
          {savingDirectScore ? "Submitting..." : "Submit Score"}
        </button>

        <button
          disabled={savingDirectScore}
          onClick={() => setDirectScoreFor(null)}
          className="w-full py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground transition disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function TieConsoleModal({
  activeTieForConsole,
  setActiveTieForConsole,
}: {
  activeTieForConsole: { tie: any; tournament: any };
  setActiveTieForConsole: React.Dispatch<React.SetStateAction<{ tie: any; tournament: any } | null>>;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-media/80 backdrop-blur-sm animate-in fade-in">
      <div className="bg-card w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl border border-border shadow-2xl overflow-hidden">
        <div className="flex justify-between items-center p-4 sm:p-5 border-b border-border shrink-0">
          <span className="text-xs font-black uppercase text-muted-foreground tracking-wider">Match Official Desk · Tie Arbiter</span>
          <button
            type="button"
            onClick={() => setActiveTieForConsole(null)}
            className="p-1.5 rounded-full text-muted-foreground hover:text-soft hover:bg-muted transition"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto flex-1">
          <TieUmpireConsole
            tie={activeTieForConsole.tie}
            tournament={activeTieForConsole.tournament}
            onClose={() => setActiveTieForConsole(null)}
          />
        </div>
      </div>
    </div>
  );
}
