import type { Dispatch, SetStateAction } from "react";
import type { BwfMatchState, ScoreConflictState } from "@/types/umpire";
import { useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { MatchService } from "@/services/matchService";
import {
  fetchTournamentMatchConflictContext,
  applyTournamentMatchCorrection,
} from "@/services/tournamentService";
import { toast } from "sonner";

/**
 * Score-revision conflict actions: keep the server's result, or apply this
 * device's result as an audited correction.
 */
export function useScoreConflictResolution({
  conflictState,
  setConflictState,
  setIsResolvingConflict,
  setHasSaved,
  match,
  userId,
  onClearOfflineQueue,
  onMatchSaved,
  handleClose,
}: {
  conflictState: ScoreConflictState | null;
  setConflictState: Dispatch<SetStateAction<ScoreConflictState | null>>;
  setIsResolvingConflict: Dispatch<SetStateAction<boolean>>;
  setHasSaved: Dispatch<SetStateAction<boolean>>;
  match: BwfMatchState;
  userId: string;
  onClearOfflineQueue?: (matchId: string) => Promise<void>;
  onMatchSaved?: (matchId: string, matchSource: "friendly" | "tournament") => void;
  handleClose: (opts?: { endBroadcast?: boolean }) => void;
}) {
  const resolveConflictKeepServer = useCallback(async () => {
    if (!conflictState) return;
    setIsResolvingConflict(true);
    try {
      if (conflictState.matchId) {
        await onClearOfflineQueue?.(conflictState.matchId);
        await MatchService.removeLiveMatch(match.id).catch(console.error);
      }
      setConflictState(null);
      toast.info("Retained server result.");
      handleClose();
    } catch (err) {
      toast.error("Failed to dismiss conflict: " + ((err instanceof Error && err.message) || err));
    } finally {
      setIsResolvingConflict(false);
    }
  }, [conflictState, onClearOfflineQueue, match.id, handleClose]);

  const resolveConflictApplyCorrection = useCallback(async (reason: string) => {
    if (!conflictState) return;
    setIsResolvingConflict(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Authentication required. Please sign in again.");

      const correctionOperationId = conflictState.correctionOperationId ?? crypto.randomUUID();
      if (!conflictState.correctionOperationId) {
        setConflictState((current) => current ? { ...current, correctionOperationId } : current);
      }

      await applyTournamentMatchCorrection({
        matchId: conflictState.matchId,
        winnerSide: conflictState.localWinnerSide,
        score: conflictState.localScore,
        sets: conflictState.localSets,
        expectedRevision: conflictState.serverRevision,
        reason,
        operationId: correctionOperationId,
      });

      if (conflictState.matchId) {
        await onClearOfflineQueue?.(conflictState.matchId);
        await MatchService.removeLiveMatch(match.id).catch(console.error);
      }

      setConflictState(null);
      setHasSaved(true);
      toast.success("Tournament match score corrected and audited!");
      onMatchSaved?.(conflictState.matchId, "tournament");
      handleClose();
    } catch (err) {
      const msg = String((err instanceof Error && err.message) || err);
      if (msg.includes("result_revision_conflict")) {
        try {
          const refreshed = await fetchTournamentMatchConflictContext({
            matchId: conflictState.matchId,
            localRevision: conflictState.localRevision,
            localWinnerSide: conflictState.localWinnerSide,
            localScore: conflictState.localScore,
            localSets: conflictState.localSets,
            team1Label: conflictState.team1Label,
            team2Label: conflictState.team2Label,
          });
          setConflictState(refreshed);
          toast.error("The server score was updated again by another official. Review the latest version.");
        } catch {
          toast.error("Result conflict changed on server. Please refresh.");
        }
      } else {
        toast.error("Failed to apply correction: " + msg);
        throw err;
      }
    } finally {
      setIsResolvingConflict(false);
    }
  }, [conflictState, onClearOfflineQueue, match.id, userId, onMatchSaved, handleClose]);

  return { resolveConflictKeepServer, resolveConflictApplyCorrection };
}
