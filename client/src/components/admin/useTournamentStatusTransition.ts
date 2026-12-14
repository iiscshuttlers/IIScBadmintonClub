import { useCallback, useState } from "react";
import { toast } from "sonner";
import { tournamentService } from "@/services/tournamentService";
import { useAdminHistory } from "@/contexts/AdminHistoryContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import type { Tournament } from "@/types/tournament";
import type { LifecycleReadinessReport } from "@/lib/tournamentReadiness";

/** "active" → "Live", "completed" → "Completed". */
export function tournamentStatusLabel(status: string): string {
  return status === "active" ? "Live" : status.charAt(0).toUpperCase() + status.slice(1);
}

export interface TransitionConfirmCopy {
  title?: string;
  description?: string;
  confirmLabel?: string;
}

/**
 * The one way the admin UI moves a tournament between statuses (Draft → Live →
 * Completed, and back): going live is readiness-checked (the start_play
 * lifecycle RPC); every change is confirmed, recorded in admin history (so it
 * can be undone) and toasted. Used by the tournament's Setup status card, its
 * "ended" banner, and Admin Home's "Needs attention" nudge.
 *
 * Returns the updated tournament, or null when cancelled/blocked/failed.
 */
export function useTournamentStatusTransition(
  opts: { onReadinessReport?: (report: LifecycleReadinessReport) => void } = {},
) {
  const [transitioning, setTransitioning] = useState(false);
  const { recordAction } = useAdminHistory();
  const { confirm } = useConfirm();
  const { onReadinessReport } = opts;

  const transition = useCallback(
    async (tournament: Tournament, newStatus: string, copy: TransitionConfirmCopy = {}): Promise<Tournament | null> => {
      const statusLabel = tournamentStatusLabel(newStatus);

      if (newStatus === "active") {
        setTransitioning(true);
        try {
          const report = await tournamentService.verifyTournamentReadiness(tournament.id, "start_play");
          if (!report.allowed) {
            onReadinessReport?.(report);
            toast.error("Tournament is not ready to go live", {
              description: `Found ${report.blockers.length} setup blocker(s). Please review and resolve them.`,
              duration: 8000,
            });
            return null;
          }
        } catch (err: any) {
          console.warn("Readiness pre-check warning:", err);
        } finally {
          setTransitioning(false);
        }
      }

      const ok = await confirm({
        title: copy.title ?? "Confirm Status Change",
        description: copy.description ?? `Move tournament to ${statusLabel}?`,
        confirmLabel: copy.confirmLabel ?? "Move",
        confirmVariant: "primary",
      });
      if (!ok) return null;

      setTransitioning(true);
      let data: Tournament;
      try {
        if (newStatus === "active") {
          await tournamentService.transitionTournamentLifecycle(tournament.id, "start_play");
          data = await tournamentService.fetchTournamentById(tournament.id);
        } else {
          data = await tournamentService.updateTournamentAndReturn(tournament.id, { status: newStatus });
        }
      } catch (err: any) {
        const message = err?.message || "Could not change status";
        if (message.includes("tournament_not_ready:") || message.includes("Cannot start_play")) {
          try {
            onReadinessReport?.(await tournamentService.verifyTournamentReadiness(tournament.id, "start_play"));
          } catch {
            // ignore
          }
          toast.error("Tournament is not ready to go active", {
            description: message.split("tournament_not_ready:")[1]?.trim() || message,
            duration: 8000,
          });
        } else {
          toast.error(message);
        }
        setTransitioning(false);
        return null;
      }
      await recordAction({
        action_type: "update",
        entity_type: "tournaments",
        entity_id: tournament.id,
        before_state: tournament,
        after_state: data,
        label: `Changed tournament "${tournament.name}" status to ${newStatus}`,
      });
      toast.success(`Status → ${statusLabel}`);
      setTransitioning(false);
      return data;
    },
    [confirm, recordAction, onReadinessReport],
  );

  return { transition, transitioning };
}
