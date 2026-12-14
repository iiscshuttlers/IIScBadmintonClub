import React, { useState, useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { umpireService } from '@/services/umpireService';
import {
  Users,
  Loader2,
  ArrowUp,
  ArrowDown,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { validateLineupAssignments } from '@/lib/teamLineupRules';
import { useConfirm } from '@/contexts/ConfirmContext';
import type {
  AddDeciderRubberResult,
  TieFormatConfig,
  TieFormatConfigObject,
  TieFormatRubber,
} from '@/types/teamTie';
import type { ConsoleTie, ConsoleTournament } from "./tie-console/types";
import { ConsoleHeader, LineupStatusBanner, PlayingOrderBanner, RuleViolationsBanner } from './tie-console/ConsoleBanners';
import { PlayingOrderEditor } from './tie-console/PlayingOrderEditor';
import { RubberRevealList } from './tie-console/RubberRevealList';
import { AddDeciderModal, EmergencySubstitutionModal } from './tie-console/ConsoleModals';
import { TieAuditTrail } from './tie-console/TieAuditTrail';
import { useTieConsoleQueries } from './tie-console/useTieConsoleQueries';

interface Props {
  tie: ConsoleTie;
  tournament: ConsoleTournament | null | undefined;
  onClose?: () => void;
}

export function TieUmpireConsole({ tie, tournament, onClose }: Props) {
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();

  const [modifyingRubber, setModifyingRubber] = useState<{
    rubber: TieFormatRubber;
    side: 'A' | 'B';
    pos: 1 | 2;
  } | null>(null);
  const [replacementPlayerId, setReplacementPlayerId] = useState<string>('');
  const [modificationReason, setModificationReason] = useState<string>('');
  const [bothCaptainsAgreed, setBothCaptainsAgreed] = useState<boolean>(false);
  const [isModifying, setIsModifying] = useState(false);

  // Playing Order editing state
  const [isEditingPlayingOrder, setIsEditingPlayingOrder] = useState<boolean>(false);
  const [customPlayingOrders, setCustomPlayingOrders] = useState<Record<number, number>>({});

  // Drag-to-reorder state
  const [dragOrderList, setDragOrderList] = useState<number[]>([]); // rubber.order values in display sequence
  const dragSrcIdx = useRef<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const { lineups, lineupsLoading, tieMatches, teamAMembers, teamBMembers, audits } = useTieConsoleQueries(tie);

  // Reveal Mutation (supports Reveal All or Individual Rubber)
  const revealMutation = useMutation({
    mutationFn: async (rubberOrder: number | null) => {
      const teamAName = tie.team_a?.name || "Team A";
      const teamBName = tie.team_b?.name || "Team B";

      const hasAnyLineupA = lineups.some((l) => l.side === 'A' && l.player1_id);
      const hasAnyLineupB = lineups.some((l) => l.side === 'B' && l.player1_id);

      // Check if both or either team has not submitted / locked
      if (!tie.lineup_locked_a && !tie.lineup_locked_b && !hasAnyLineupA && !hasAnyLineupB) {
        throw new Error(`Cannot reveal: Neither ${teamAName} nor ${teamBName} has submitted a lineup yet.`);
      }
      if (!tie.lineup_locked_a && !tie.lineup_locked_b) {
        throw new Error(`Cannot reveal: Neither ${teamAName} nor ${teamBName} has locked their secret lineup yet.`);
      }
      if (!tie.lineup_locked_a && !hasAnyLineupA) {
        throw new Error(`Cannot reveal: ${teamAName} has not submitted a lineup yet.`);
      }
      if (!tie.lineup_locked_b && !hasAnyLineupB) {
        throw new Error(`Cannot reveal: ${teamBName} has not submitted a lineup yet.`);
      }
      if (!tie.lineup_locked_a) {
        throw new Error(`Cannot reveal: ${teamAName} is yet to submit and lock their lineup.`);
      }
      if (!tie.lineup_locked_b) {
        throw new Error(`Cannot reveal: ${teamBName} is yet to submit and lock their lineup.`);
      }

      if (!hasAnyLineupA && !hasAnyLineupB) {
        throw new Error(`Cannot reveal: No player assignments found in either team's lineup.`);
      }
      if (!hasAnyLineupA) {
        throw new Error(`Cannot reveal: No player assignments found for ${teamAName}.`);
      }
      if (!hasAnyLineupB) {
        throw new Error(`Cannot reveal: No player assignments found for ${teamBName}.`);
      }

      // Check individual rubber if specified
      if (rubberOrder !== null) {
        const rubberLineupA = lineups.find((l) => l.side === 'A' && l.rubber_order === rubberOrder);
        const rubberLineupB = lineups.find((l) => l.side === 'B' && l.rubber_order === rubberOrder);
        const hasPlayerA = Boolean(rubberLineupA?.player1_id);
        const hasPlayerB = Boolean(rubberLineupB?.player1_id);
        if (!hasPlayerA && !hasPlayerB) {
          throw new Error(`Cannot reveal Rubber #${rubberOrder}: Neither team has assigned players for this rubber.`);
        }
        if (!hasPlayerA) {
          throw new Error(`Cannot reveal Rubber #${rubberOrder}: ${teamAName} has not assigned players for this rubber.`);
        }
        if (!hasPlayerB) {
          throw new Error(`Cannot reveal Rubber #${rubberOrder}: ${teamBName} has not assigned players for this rubber.`);
        }
      }

      await umpireService.revealTieLineup({
        tieId: tie.id,
        rubberOrder,
      });
    },
    onSuccess: (_, rubberOrder) => {
      toast.success(rubberOrder ? `Rubber #${rubberOrder} revealed successfully!` : "All rubbers revealed successfully!");
      queryClient.invalidateQueries({ queryKey: ['tie_lineups_both', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tie_matches', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tie_lineup_audits', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tournament_ties'] });
    },
    onError: (err) => toast.error(err.message)
  });

  // Client-side validated reveal handler with clear user feedback
  const handleReveal = (rubberOrder: number | null) => {
    const teamAName = tie.team_a?.name || "Team A";
    const teamBName = tie.team_b?.name || "Team B";

    const hasAnyLineupA = lineups.some((l) => l.side === 'A' && l.player1_id);
    const hasAnyLineupB = lineups.some((l) => l.side === 'B' && l.player1_id);

    if (!tie.lineup_locked_a && !tie.lineup_locked_b && !hasAnyLineupA && !hasAnyLineupB) {
      toast.error(`Cannot reveal: Neither ${teamAName} nor ${teamBName} has submitted a lineup yet.`);
      return;
    }
    if (!tie.lineup_locked_a && !tie.lineup_locked_b) {
      toast.error(`Cannot reveal: Neither ${teamAName} nor ${teamBName} has locked their secret lineup yet.`);
      return;
    }
    if (!tie.lineup_locked_a && !hasAnyLineupA) {
      toast.error(`Cannot reveal: ${teamAName} has not submitted a lineup yet.`);
      return;
    }
    if (!tie.lineup_locked_b && !hasAnyLineupB) {
      toast.error(`Cannot reveal: ${teamBName} has not submitted a lineup yet.`);
      return;
    }
    if (!tie.lineup_locked_a) {
      toast.error(`Cannot reveal: ${teamAName} is yet to submit and lock their lineup.`);
      return;
    }
    if (!tie.lineup_locked_b) {
      toast.error(`Cannot reveal: ${teamBName} is yet to submit and lock their lineup.`);
      return;
    }

    if (!hasAnyLineupA && !hasAnyLineupB) {
      toast.error(`Cannot reveal: No player assignments found in either team's lineup.`);
      return;
    }
    if (!hasAnyLineupA) {
      toast.error(`Cannot reveal: No player assignments found for ${teamAName}.`);
      return;
    }
    if (!hasAnyLineupB) {
      toast.error(`Cannot reveal: No player assignments found for ${teamBName}.`);
      return;
    }

    if (rubberOrder !== null) {
      const rubberLineupA = lineups.find((l) => l.side === 'A' && l.rubber_order === rubberOrder);
      const rubberLineupB = lineups.find((l) => l.side === 'B' && l.rubber_order === rubberOrder);
      const hasPlayerA = Boolean(rubberLineupA?.player1_id);
      const hasPlayerB = Boolean(rubberLineupB?.player1_id);
      if (!hasPlayerA && !hasPlayerB) {
        toast.error(`Cannot reveal Rubber #${rubberOrder}: Neither team has assigned players for this rubber.`);
        return;
      }
      if (!hasPlayerA) {
        toast.error(`Cannot reveal Rubber #${rubberOrder}: ${teamAName} has not assigned players for this rubber.`);
        return;
      }
      if (!hasPlayerB) {
        toast.error(`Cannot reveal Rubber #${rubberOrder}: ${teamBName} has not assigned players for this rubber.`);
        return;
      }
    }

    if (totalRuleViolations > 0) {
      confirm({
        title: "Rule Violations Detected in Lineups",
        description: `There are ${totalRuleViolations} active rule violation(s) across team lineups (e.g. repetition cap, same-discipline or gender mismatch). Are you sure you want to override and reveal ${rubberOrder !== null ? `Rubber #${rubberOrder}` : 'all rubbers'}?`,
        confirmLabel: "Override & Reveal",
        confirmVariant: "danger"
      }).then((confirmed) => {
        if (confirmed) {
          revealMutation.mutate(rubberOrder);
        }
      });
      return;
    }

    revealMutation.mutate(rubberOrder);
  };

  // Set Playing Order Mutation
  const setPlayingOrderMutation = useMutation({
    mutationFn: async (orders: { rubber_order: number; playing_order: number }[]) => {
      await umpireService.setTiePlayingOrder({
        tieId: tie.id,
        playingOrders: orders,
        reason: 'Playing order arbitrated and confirmed by match official',
      });
    },
    onSuccess: () => {
      toast.success("Official playing order confirmed and updated!");
      setIsEditingPlayingOrder(false);
      queryClient.invalidateQueries({ queryKey: ['tie_matches', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tie_lineup_audits', tie.id] });
    },
    onError: (err) => toast.error(err.message)
  });

  // Emergency substitution submit (Enforces dual-captain agreement)
  const handleEmergencyModify = async () => {
    if (!modifyingRubber || !replacementPlayerId) {
      toast.error("Please choose a replacement player from the roster.");
      return;
    }
    if (!modificationReason.trim()) {
      toast.error("A valid reason is required for emergency player replacement.");
      return;
    }
    if (!bothCaptainsAgreed) {
      toast.error("Both team captains must formally agree before an emergency replacement can be authorized.");
      return;
    }

    setIsModifying(true);
    try {
      await umpireService.emergencyModifyLineup({
        tieId: tie.id,
        side: modifyingRubber.side,
        rubberOrder: modifyingRubber.rubber.order,
        pos: modifyingRubber.pos,
        newPlayerId: replacementPlayerId,
        reason: modificationReason,
        bothCaptainsAgreed: true,
      });

      toast.success("Player replaced and logged with dual-captain consent in audit trail.");
      setModifyingRubber(null);
      setReplacementPlayerId('');
      setModificationReason('');
      setBothCaptainsAgreed(false);
      queryClient.invalidateQueries({ queryKey: ['tie_lineups_both', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tie_matches', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tie_lineup_audits', tie.id] });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setIsModifying(false);
    }
  };

  const rawConfig = tournament?.tie_format_config as TieFormatConfig | null | undefined;
  let baseRubbers: TieFormatRubber[] = [];
  if (Array.isArray(rawConfig)) baseRubbers = rawConfig;
  else if (rawConfig?.rubbers && Array.isArray(rawConfig.rubbers)) baseRubbers = rawConfig.rubbers;

  // Combine format rubbers and tieMatches rubbers (including dynamic tiebreaker deciders)
  const rubbers = [...baseRubbers];
  tieMatches.forEach((m) => {
    if (!rubbers.some((r) => r.order === m.rubber_order)) {
      rubbers.push({
        order: m.rubber_order,
        label: m.rubber_label || `Rubber ${m.rubber_order}`,
        category: m.category,
        best_of_sets: m.best_of_sets,
        points_to_win: m.points_to_win,
        is_decider_tiebreaker: m.is_decider_tiebreaker
      });
    }
  });

  // Decider Modal State
  const [showAddDeciderModal, setShowAddDeciderModal] = useState(false);
  const [newDeciderCategory, setNewDeciderCategory] = useState<string>('XD');
  const [newDeciderLabel, setNewDeciderLabel] = useState<string>('XD 2 (Decider)');
  const [newDeciderSets, setNewDeciderSets] = useState<number>(1);
  const [newDeciderPoints, setNewDeciderPoints] = useState<number>(21);

  const addDeciderMutation = useMutation({
    mutationFn: async () => {
      return await umpireService.addDeciderRubber({
        tieId: tie.id,
        category: newDeciderCategory,
        label: newDeciderLabel,
        bestOfSets: newDeciderSets,
        pointsToWin: newDeciderPoints,
      });
    },
    onSuccess: (data) => {
      toast.success(`Added ${(data as AddDeciderRubberResult).label} to the tie! Captains can now submit their decider lineup.`);
      setShowAddDeciderModal(false);
      queryClient.invalidateQueries({ queryKey: ['tie_matches', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tie_lineups_both', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tournament_ties'] });
    },
    onError: (err) => toast.error(`Failed to add decider: ${err.message}`)
  });

  const revealDeciderMutation = useMutation({
    mutationFn: async () => {
      return await umpireService.revealDeciderRubber(tie.id);
    },
    onSuccess: () => {
      toast.success("Decider rubber revealed! Match is now active.");
      queryClient.invalidateQueries({ queryKey: ['tie_matches', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tie_lineups_both', tie.id] });
      queryClient.invalidateQueries({ queryKey: ['tournament_ties'] });
    },
    onError: (err) => toast.error(`Failed to reveal decider: ${err.message}`)
  });

  // Sync customPlayingOrders and dragOrderList on first load
  useEffect(() => {
    if (rubbers.length > 0) {
      const initial: Record<number, number> = {};
      rubbers.forEach((r) => {
        const match = tieMatches.find((m) => m.rubber_order === r.order);
        const lineupA = lineups.find((l) => l.side === 'A' && l.rubber_order === r.order);
        const lineupB = lineups.find((l) => l.side === 'B' && l.rubber_order === r.order);
        initial[r.order] = match?.playing_order || lineupA?.proposed_playing_order || lineupB?.proposed_playing_order || r.order;
      });
      setCustomPlayingOrders(initial);
      // Build initial drag list sorted by current playing order
      const sorted = [...rubbers].sort((a, b) => (initial[a.order] ?? a.order) - (initial[b.order] ?? b.order));
      setDragOrderList(sorted.map((r) => r.order));
    }
  }, [rubbers.length, tieMatches.length, lineups.length]);

  // Drag handlers for playing order editor
  const handleDragStart = (idx: number) => {
    dragSrcIdx.current = idx;
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    setDragOverIdx(idx);
  };

  const handleDrop = (idx: number) => {
    const src = dragSrcIdx.current;
    if (src === null || src === idx) {
      setDragOverIdx(null);
      return;
    }
    const newList = [...dragOrderList];
    const [moved] = newList.splice(src, 1);
    newList.splice(idx, 0, moved);
    setDragOrderList(newList);
    // Recompute customPlayingOrders based on new positions
    const newOrders: Record<number, number> = {};
    newList.forEach((rubberOrder, position) => {
      newOrders[rubberOrder] = position + 1;
    });
    setCustomPlayingOrders(newOrders);
    dragSrcIdx.current = null;
    setDragOverIdx(null);
  };

  const handleDragEnd = () => {
    dragSrcIdx.current = null;
    setDragOverIdx(null);
  };

  if (lineupsLoading) return <div className="p-8 text-center"><Loader2 className="w-8 h-8 animate-spin mx-auto text-primary" /></div>;

  // Playing Order Discrepancy Analysis
  let hasOrderDiscrepancy = false;
  let isBothCaptainsLocked = tie.lineup_locked_a && tie.lineup_locked_b;
  const rubberComparison = rubbers.map((rubber) => {
    const lineupA = lineups.find((l) => l.side === 'A' && l.rubber_order === rubber.order);
    const lineupB = lineups.find((l) => l.side === 'B' && l.rubber_order === rubber.order);
    const match = tieMatches.find((m) => m.rubber_order === rubber.order);

    const orderA = lineupA?.proposed_playing_order ?? rubber.order;
    const orderB = lineupB?.proposed_playing_order ?? rubber.order;
    const matchOrder = match?.playing_order ?? customPlayingOrders[rubber.order] ?? orderA;
    const isDiscrepant = orderA !== orderB;
    if (isDiscrepant) hasOrderDiscrepancy = true;

    return {
      rubber,
      lineupA,
      lineupB,
      match,
      orderA,
      orderB,
      matchOrder,
      isDiscrepant,
      isRevealed: lineupA?.is_revealed || lineupB?.is_revealed || !!match?.revealed_at
    };
  });

  // Real-time Lineup Rule Checks for both sides
  const rulesObj: TieFormatConfigObject = typeof rawConfig === 'object' && !Array.isArray(rawConfig) ? rawConfig : {};
  const rulesConfig = {
    max_rubbers_per_male: rulesObj.max_rubbers_per_male ?? tournament?.max_rubbers_per_player ?? 2,
    max_rubbers_per_female: rulesObj.max_rubbers_per_female ?? tournament?.max_rubbers_per_player ?? 2,
    max_rubbers_per_player: tournament?.max_rubbers_per_player ?? 2,
    allow_same_discipline_repeat: rulesObj.allow_same_discipline_repeat ?? false,
    allow_repeat_in_decider: rulesObj.allow_repeat_in_decider ?? true,
    allow_same_event_repeat_in_decider: rulesObj.allow_same_event_repeat_in_decider ?? false,
    ignore_gender_rules: tournament?.ignore_gender_rules
  };

  const assignmentsA: Record<number, { player1_id: string; player2_id?: string }> = {};
  const assignmentsB: Record<number, { player1_id: string; player2_id?: string }> = {};
  lineups.forEach((l) => {
    if (l.side === 'A') {
      assignmentsA[l.rubber_order] = { player1_id: l.player1_id, player2_id: l.player2_id };
    } else if (l.side === 'B') {
      assignmentsB[l.rubber_order] = { player1_id: l.player1_id, player2_id: l.player2_id };
    }
  });

  const deciderMatch = tieMatches.find((m) => m.is_decider_tiebreaker);
  const deciderMatchParam = deciderMatch ? { rubber_order: deciderMatch.rubber_order, category: deciderMatch.category } : undefined;

  const validationA = validateLineupAssignments(assignmentsA, rubbers, teamAMembers, rulesConfig, deciderMatchParam);
  const validationB = validateLineupAssignments(assignmentsB, rubbers, teamBMembers, rulesConfig, deciderMatchParam);
  const totalRuleViolations = validationA.errors.length + validationB.errors.length;

  // Sort rubbers for display by their current match playing order
  const sortedRubbers = [...rubberComparison].sort((a, b) => a.matchOrder - b.matchOrder);


  return (
    <div className="bg-card rounded-3xl border border-border p-5 sm:p-6 shadow-sm space-y-6">
      
      {/* Header */}
      <ConsoleHeader
        tie={tie}
        tournament={tournament}
        isBothCaptainsLocked={isBothCaptainsLocked}
        isEditingPlayingOrder={isEditingPlayingOrder}
        setIsEditingPlayingOrder={setIsEditingPlayingOrder}
        setShowAddDeciderModal={setShowAddDeciderModal}
        handleReveal={handleReveal}
        revealMutation={revealMutation}
      />

      {/* Official Lineup Submission Status Banner */}
      <LineupStatusBanner tie={tie} handleReveal={handleReveal} revealMutation={revealMutation} />

      {/* Rule Violations Warning Banner for Official */}
      {totalRuleViolations > 0 && (
        <RuleViolationsBanner tie={tie} totalRuleViolations={totalRuleViolations} validationA={validationA} validationB={validationB} />
      )}

      {/* Playing Order Comparison Banner */}

      <PlayingOrderBanner tie={tie} hasOrderDiscrepancy={hasOrderDiscrepancy} setIsEditingPlayingOrder={setIsEditingPlayingOrder} />

      {/* Playing Order Arbitration Editor (when toggled) */}
      {isEditingPlayingOrder && (
        <PlayingOrderEditor
          tie={tie}
          rubbers={rubbers}
          rubberComparison={rubberComparison}
          customPlayingOrders={customPlayingOrders}
          setIsEditingPlayingOrder={setIsEditingPlayingOrder}
          setPlayingOrderMutation={setPlayingOrderMutation}
          dragOrderList={dragOrderList}
          dragOverIdx={dragOverIdx}
          handleDragStart={handleDragStart}
          handleDragOver={handleDragOver}
          handleDrop={handleDrop}
          handleDragEnd={handleDragEnd}
        />
      )}

      {/* Side-by-Side Rubbers Comparison & Granular Reveal */}
      <RubberRevealList
        tie={tie}
        sortedRubbers={sortedRubbers}
        handleReveal={handleReveal}
        revealMutation={revealMutation}
        revealDeciderMutation={revealDeciderMutation}
        setModifyingRubber={setModifyingRubber}
      />

      {/* Emergency Modification Modal with Dual-Captain Agreement */}
      {modifyingRubber && (
        <EmergencySubstitutionModal
          tie={tie}
          modifyingRubber={modifyingRubber}
          setModifyingRubber={setModifyingRubber}
          replacementPlayerId={replacementPlayerId}
          setReplacementPlayerId={setReplacementPlayerId}
          teamAMembers={teamAMembers}
          teamBMembers={teamBMembers}
          modificationReason={modificationReason}
          setModificationReason={setModificationReason}
          bothCaptainsAgreed={bothCaptainsAgreed}
          setBothCaptainsAgreed={setBothCaptainsAgreed}
          isModifying={isModifying}
          handleEmergencyModify={handleEmergencyModify}
        />
      )}

      {/* Audit Trail Section */}
      {audits.length > 0 && (
        <TieAuditTrail audits={audits} />
      )}

      {/* Add Decider Modal */}
      {showAddDeciderModal && (
        <AddDeciderModal
          setShowAddDeciderModal={setShowAddDeciderModal}
          newDeciderCategory={newDeciderCategory}
          setNewDeciderCategory={setNewDeciderCategory}
          newDeciderLabel={newDeciderLabel}
          setNewDeciderLabel={setNewDeciderLabel}
          newDeciderSets={newDeciderSets}
          setNewDeciderSets={setNewDeciderSets}
          newDeciderPoints={newDeciderPoints}
          setNewDeciderPoints={setNewDeciderPoints}
          addDeciderMutation={addDeciderMutation}
        />
      )}

    </div>
  );
}
