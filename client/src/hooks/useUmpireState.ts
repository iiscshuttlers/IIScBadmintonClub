import { playPointEffect, playMilestoneEffect, playMatchWonEffect } from "@/lib/umpire/umpireEffects";
import { useState, useEffect, useRef, useMemo } from "react";
import type { TournamentMatchForUmpire } from "@/components/umpire/UmpireTournamentTab";
import { useUmpireStore } from "@/store/umpireStore";
import { isMasterAdminEmail as isAdminEmail } from "@/lib/admin";
import { supabase } from "@/lib/supabase";
import {
  MatchService,
  getLiveMatchesFromSiteData,
  requestLiveMatchTakeover,
  transferMatchScorer,
} from "@/services/matchService";
import {
  startTournamentMatchChecked,
  submitTournamentMatch,
  fetchTournamentMatchConflictContext,
} from "@/services/tournamentService";
import { setTournamentMatchResultNote } from "@/services/matchService";
import { toast } from "sonner";
import { Capacitor } from "@capacitor/core";
import { ScoringLogic, type MatchFormat } from "@/lib/umpire/scoringLogic";
import type { PlayerSlim as Player } from "@/types";
import {
  MatchEditState,
  BwfMatchState,
  PointLogEntry,
  CardType,
  CardTarget,
  ScoreConflictState,
} from "@/types/umpire";
import { usePlayers, usePlayerBuddies } from "@/hooks/usePlayers";
import { computeAddPoint, computeDeductPoint, computeForceEndSet, computeEditSet, undoLastRallyPlan } from "@/lib/umpire/umpireMutations";
import { useUmpireHelpers } from "@/hooks/useUmpireHelpers";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import {
  FORMAT_BY_CATEGORY,
  buildInitialUmpireMatch,
  deleteSetUpdates,
  pointFeedback,
  reopenSetUpdates,
  savedWinnerSide,
  scoreAlertMessage,
  serveInfo,
  startErrorToast,
  startingRightCourts,
  undoLastSetUpdates,
} from "@/lib/umpire/umpireStateLogic";
import { runTournamentResultSideEffects } from "@/lib/umpire/tournamentResultSideEffects";
import { useBreakTimer } from "@/hooks/umpire/useBreakTimer";
import { useLiveMatchGuards } from "@/hooks/umpire/useLiveMatchGuards";
import { useScoreConflictResolution } from "@/hooks/umpire/useScoreConflictResolution";

const newEngineId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

const errorText = (err: unknown) =>
  String((err instanceof Error && err.message) || (err as { message?: string })?.message || err || "");

export interface UmpireStateProps {
  userId: string;
  userEmail: string;
  userName: string;
  isTournamentUmpire?: boolean;
  friendlyOnly?: boolean;
  initialMatchState?: BwfMatchState | MatchEditState | null;
  tournamentMatch?: TournamentMatchForUmpire | null;
  onClose: () => void;
  onMatchSaved?: (matchId: string, matchSource: "friendly" | "tournament") => void;
  onClearOfflineQueue?: (matchId: string) => Promise<void>;
  /**
   * Practice (umpire training): the engine scores as usual but nothing
   * reaches the server: no live broadcast, no club alerts, no saves, no
   * notifications, no scorer handover, no realtime listener.
   */
  practice?: boolean;
}

/** Shown whenever practice skips something a real match would send. */
export const PRACTICE_NOTHING_SAVED = "Practice: nothing is saved";

export function useUmpireState({
  userId,
  userEmail,
  userName,
  isTournamentUmpire,
  friendlyOnly,
  initialMatchState,
  tournamentMatch,
  onClose,
  onMatchSaved,
  onClearOfflineQueue,
  practice = false,
}: UmpireStateProps) {
  const { isUmpire: isRoleUmpire, isAdmin: isRoleAdmin } = useAuth();
  const isAdmin = isAdminEmail(userEmail) || Boolean(isRoleAdmin);
  const { confirm } = useConfirm();
  // Use Zustand store instead
  const {
    match: storeMatch, setMatch, updateMatch: storeUpdateMatch,
    showLog, setShowLog,
    showChangeEnds, setShowChangeEnds,
    changeEndsReason, setChangeEndsReason,
    changeEndsTitle, setChangeEndsTitle,
    pendingBreakAfterEnds, setPendingBreakAfterEnds,
    showCardPanel, setShowCardPanel,
    cardTarget, setCardTarget,
    showRetireModal, setShowRetireModal,
    isEditSetupOpen, setIsEditSetupOpen,
    showToolsMenu, setShowToolsMenu,
    isDirectScoreOpen, setIsDirectScoreOpen,
    isSaving, setIsSaving,
    showFullTimer, setShowFullTimer,
    directSetsText, setDirectSetsText,
    directWinner, setDirectWinner,
    breakSecondsLeft, setBreakSecondsLeft,
    breakTotalSeconds, setBreakTotalSeconds,
    breakLabel, setBreakLabel
  } = useUmpireStore();

  const hasSaved = useUmpireStore((s) => s.hasSaved);
  const setHasSaved = useUmpireStore((s) => s.setHasSaved);
  const storeKey = useUmpireStore((s) => s.matchKey);
  const [conflictState, setConflictState] = useState<ScoreConflictState | null>(null);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);
  /** Someone else holds the single-scorer lock on this match: their name. */
  const [scorerLock, setScorerLock] = useState<{ name: string } | null>(null);
  const [handoverRequested, setHandoverRequested] = useState(false);

  useEffect(() => {
    if (storeMatch?.status === "playing") {
      setHasSaved(false);
    }
  }, [storeMatch?.status, setHasSaved]);

  // The store is shared by every engine; it belongs to one match at a time.
  // Tournament matches are keyed by their row id, friendlies by their own id.
  const [engineKey] = useState(() => {
    const fromProps = tournamentMatch?.id
      ?? (initialMatchState && "id" in initialMatchState ? (initialMatchState as { id?: string }).id : undefined);
    return fromProps || `local-${newEngineId()}`;
  });
  const freshMatch = useMemo(
    () => buildInitialUmpireMatch({ initialMatchState, tournamentMatch, userId, userName }),
    // Built once per engine: later prop changes must not replace a match in play.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engineKey],
  );
  const ownsStore = Boolean(storeMatch) && storeKey === engineKey;
  const match = ownsStore ? storeMatch! : freshMatch;

  useEffect(() => {
    if (ownsStore) return;
    // Another match (or nothing) is in the store: start clean from the props.
    const store = useUmpireStore.getState();
    store.reset();
    store.setMatchKey(engineKey);
    store.setMatch(freshMatch);
    if (initialMatchState && 'is_edit_mode' in initialMatchState && initialMatchState.is_edit_mode) {
      setDirectSetsText(freshMatch.setsHistory.join(","));
      setDirectWinner(freshMatch.winner || null);
      setIsDirectScoreOpen(true);
    }
  }, [ownsStore, engineKey, freshMatch, initialMatchState, setDirectSetsText, setDirectWinner, setIsDirectScoreOpen]);

  const scorerLockRef = useRef(scorerLock);
  scorerLockRef.current = scorerLock;

  // Practice: no realtime listener (an empty id skips it) and no "leave
  // page?" prompt (nothing unsaved can be lost).
  const practiceGuardMatch = useMemo(() => ({ ...freshMatch, id: "", status: "finished" as const }), [freshMatch]);
  useLiveMatchGuards({
    match: practice ? practiceGuardMatch : match,
    userId,
    setMatch,
    hasSaved: practice || hasSaved,
    // Scorer handover: the server moved the single-scorer lock (transfer_match_scorer).
    onRemoteChange: (remoteMatch, local) => {
      const isTournament = !local.isFriendly && (local.isTournamentMatch || !!tournamentMatch);
      if (!isTournament || !remoteMatch.umpireId) return false;
      if (remoteMatch.umpireId === userId && scorerLockRef.current) {
        // The match was handed to us: carry on from the live snapshot.
        setScorerLock(null);
        setHandoverRequested(false);
        setMatch({ ...remoteMatch, takeoverRequest: undefined });
        toast.success("You're now scoring this match");
        return true;
      }
      if (remoteMatch.umpireId !== userId && !scorerLockRef.current && local.status === "playing") {
        // Handed to someone else (by us, the referee or an organiser): stop scoring here.
        setScorerLock({ name: remoteMatch.umpireName || "another official" });
        toast.info(`${remoteMatch.umpireName || "Another official"} is scoring this match now`);
        return true;
      }
      if (remoteMatch.umpireId !== userId && scorerLockRef.current) {
        // Read-only view: follow the real scorer's score.
        setMatch({ ...remoteMatch, takeoverRequest: local.takeoverRequest });
        return true;
      }
      return false;
    },
  });

  // Opened on a match someone else is scoring (a live snapshot with their
  // name on it): start read-only instead of letting every tap be refused.
  useEffect(() => {
    const isTournament = !freshMatch.isFriendly && (freshMatch.isTournamentMatch || !!tournamentMatch);
    if (isTournament && freshMatch.status === "playing" && freshMatch.umpireId && freshMatch.umpireId !== userId) {
      setScorerLock({ name: freshMatch.umpireName || "another official" });
    }
    // Once per engine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineKey]);
  
    // Discipline cards: per player slot, array of card types issued
    // cards now in Zustand
    const cards = useUmpireStore(s => s.cards);
    const setCards = useUmpireStore(s => s.setCards);
  
    // Overlay / modal flags
    // showLog now in Zustand
    // showChangeEnds now in Zustand
    // changeEndsReason now in Zustand
    // pendingBreakAfterEnds now in Zustand
  
    // showCardPanel now in Zustand
    // cardTarget now in Zustand
  
    // showRetireModal now in Zustand
    // isEditSetupOpen now in Zustand
    // showToolsMenu now in Zustand
  
    // isDirectScoreOpen now in Zustand
    // showFullTimer now in Zustand
    // directSetsText now in Zustand
    // directWinner now in Zustand
  
    // Buddy check for regular users: load own buddies list once
    const { data: myBuddiesData } = usePlayerBuddies(userId, { enabled: !practice && !isAdmin && !isRoleUmpire && !isTournamentUmpire });
    const myBuddies = myBuddiesData || [];

    const selectedPlayerIds = [match.t1.p1Id, match.t1.p2Id, match.t2.p1Id, match.t2.p2Id].filter(Boolean) as string[];
    const buddyCheckPassed = practice || isAdmin || isRoleUmpire || isTournamentUmpire
      || selectedPlayerIds.length === 0
      || selectedPlayerIds.some(id => myBuddies.includes(id));
  
    const { startBreak, endBreak } = useBreakTimer({
      breakSecondsLeft,
      setBreakSecondsLeft,
      setBreakTotalSeconds,
      setBreakLabel,
      setShowFullTimer,
    });
  
    const { data: playersData } = usePlayers();
  const players = useMemo(() => (playersData as unknown as Player[]) || [], [playersData]);
  
    const { getName, getGender, getInferredCategory, deduceCategory } = useUmpireHelpers(players, match);
    /** Look up who holds the scorer lock, for the read-only banner. */
    const showScorerLock = async () => {
      let name = "another official";
      try {
        const live = await getLiveMatchesFromSiteData();
        const entry = live?.[match.id] as BwfMatchState | undefined;
        if (entry?.umpireName && entry.umpireId !== userId) name = entry.umpireName;
      } catch { /* the banner works without a name */ }
      setScorerLock({ name });
    };

    const updateMatch = async (updates: Partial<BwfMatchState>) => {
      const next = { ...match, ...updates };
      next.inferredCategory = getInferredCategory(next.category, next.t1, next.t2);
      setMatch(next);
      if (practice) return; // practice: the score stays on this screen
      if (scorerLockRef.current) return; // read-only: someone else is scoring
      // The live snapshot is the only write: for tournament matches the server
      // also mirrors the running score onto the match row (upsert_live_match_by_id).
      // The old direct UPDATE here was filtered to 0 rows by RLS for tournament
      // officials, so their lists and the referee desk never saw the score.
      await MatchService.upsertLiveMatch(next.id, next).catch((err) => {
        const msg = errorText(err);
        if (msg.includes("scorer_locked")) {
          void showScorerLock();
          toast.error("Another official is scoring this match", {
            id: "scorer-locked",
            description: "Your taps aren't saved. Ask them, the referee or an organiser to hand it over.",
          });
        } else if (msg.includes("match_not_live")) {
          toast.error("This match isn't live any more", {
            id: "match-not-live",
            description: "It may have been finished, reset or corrected elsewhere. Go back and reload the list.",
          });
        } else if (msg.includes("Not authorized") || msg.includes("42501")) {
          toast.error("You're not an official for this match", { id: "not-official" });
        } else {
          toast.error("Live score didn't reach the server: check your connection", { id: "broadcast-failed" });
        }
      });
    };

    /**
     * Take the match over without the scorer's OK: allowed for the referee,
     * organisers and admins (the server decides), e.g. when the scorer's
     * phone died.
     */
    const takeOverNow = async () => {
      if (practice) {
        toast.info(PRACTICE_NOTHING_SAVED, { id: "practice-skip" });
        return;
      }
      try {
        await transferMatchScorer(tournamentMatch?.id || match.dbId || match.id, userId);
        const live = await getLiveMatchesFromSiteData().catch(() => ({} as Record<string, unknown>));
        const entry = live?.[match.id] as BwfMatchState | undefined;
        setScorerLock(null);
        setHandoverRequested(false);
        if (entry?.t1 && entry?.t2) setMatch({ ...entry, takeoverRequest: undefined, umpireId: userId, umpireName: userName });
        toast.success("You're scoring this match now");
      } catch (err) {
        const msg = errorText(err);
        toast.error(
          msg.includes("not_allowed")
            ? "Only the referee or an organiser can take over without the scorer's OK. Ask for a handover instead."
            : "Could not take over: " + msg,
        );
      }
    };

    /** Ask the current scorer to hand the match over (they approve on their phone). */
    const requestHandover = async () => {
      if (practice) {
        toast.info(PRACTICE_NOTHING_SAVED, { id: "practice-skip" });
        return;
      }
      try {
        await requestLiveMatchTakeover(match.id);
        setHandoverRequested(true);
        toast.success("Request sent", { description: "Scoring opens here as soon as it's handed over." });
      } catch (err) {
        toast.error("Could not ask for the match: " + errorText(err));
      }
    };
  

  
    // ── Start Match ─────────────────────────────────────────────────────────────
  
    const startMatch = async () => {
      if (!match.t1.p1Id || !match.t2.p1Id) {
        toast.error("Please fill in Player 1 for both teams");
        return;
      }
      if (!buddyCheckPassed) {
        toast.error("You must be a buddy of at least one player.");
        return;
      }
      const cat = match.customCategory || deduceCategory();
      if (cat === "Hybrid") {
        toast.error("Invalid format: Singles vs Doubles matches are not allowed.");
        return;
      }
      await updateMatch({
        status: "playing",
        category: cat,
        // At 0-0 the server stands in the right service court, and the chosen
        // receiver stands in theirs (see startingRightCourts).
        ...startingRightCourts(match),
        // Resolve names from player records, but keep any existing p2Name when
        // the partner has no linked record — blanking it here would contradict
        // the doubles check, which now also accepts a partner known by name.
        t1: { ...match.t1, p1Name: getName(match.t1.p1Id) || match.t1.p1Name, p2Name: match.t1.p2Id ? getName(match.t1.p2Id) : match.t1.p2Name },
        t2: { ...match.t2, p1Name: getName(match.t2.p1Id) || match.t2.p1Name, p2Name: match.t2.p2Id ? getName(match.t2.p2Id) : match.t2.p2Name },
      });
      toast.success("Match Broadcast Started!");
    };

    // Tournament variant — names already set, player IDs may be null (external players)
    const startTournamentMatch = async () => {
      const cat = tournamentMatch ? (FORMAT_BY_CATEGORY[tournamentMatch.category] ?? "Singles") : match.category;
      if (tournamentMatch && !practice) {
        try {
          const receipt = await startTournamentMatchChecked({
            p_match_id: tournamentMatch.id,
            p_expected_court: tournamentMatch.court_number,
            p_expected_scheduled_at: tournamentMatch.scheduled_at,
          });
          // Already started by someone else: don't open a second scoreboard
          // over theirs (every point would be refused as scorer_locked).
          if (receipt?.reason === "already_started" && tournamentMatch.umpired_by && tournamentMatch.umpired_by !== userId) {
            // Show their live score read-only (with "ask to take over").
            const live = await getLiveMatchesFromSiteData().catch(() => ({} as Record<string, unknown>));
            const entry = live?.[tournamentMatch.id] as BwfMatchState | undefined;
            if (entry?.t1 && entry?.t2) setMatch({ ...entry, id: tournamentMatch.id });
            await showScorerLock();
            toast.info("This match is already being scored", {
              description: "Ask for it to be handed over, or go back to the list.",
            });
            return;
          }
        } catch (error) {
          const message = (error instanceof Error ? error.message : undefined) ?? "Could not start the tournament match";
          const refusal = startErrorToast(message);
          if (refusal.description !== undefined) toast.error(refusal.title, { description: refusal.description });
          else toast.error(refusal.title);
          return;
        }
      }
      await updateMatch({
        status: "playing",
        category: cat,
        // At 0-0 the server stands in the right service court, and the chosen
        // receiver stands in theirs (see startingRightCourts).
        ...startingRightCourts(match),
        // preserve pre-filled names — do NOT call getName() which needs player IDs
        t1: { ...match.t1 },
        t2: { ...match.t2 },
      });
      toast.success("Tournament match started!");
    };
  
    // ── Add Point ───────────────────────────────────────────────────────────────
  
    const handleEditSet = (index: number, newT1Str: string, newT2Str: string) => {
      const updates = computeEditSet(match, index, newT1Str, newT2Str);
      updateMatch(updates);
    };
  
    const undoSetFinish = () => {
      const updates = undoLastSetUpdates(match);
      if (!updates) return;
      updateMatch(updates);
      toast.success("Set finish undone!");
    };
    
    const deleteSet = (index: number) => {
      const updates = deleteSetUpdates(match, index);
      if (!updates) return;
      updateMatch(updates);
      toast.success(`Set ${index + 1} deleted!`);
    };

    const reopenSet = async (index: number) => {
      if (index < 0 || index >= match.setsHistory.length) return;
      const ok = await confirm({
        title: `Reopen Set ${index + 1}?`,
        description: `Are you sure you want to reopen Set ${index + 1}? All sets after this will be deleted.`,
        confirmLabel: "Reopen Set",
        confirmVariant: "danger"
      });
      if (!ok) return;

      const updates = reopenSetUpdates(match, index);
      if (updates) updateMatch(updates);
      toast.success(`Set ${index + 1} reopened!`);
    };

    const forceEndSet = () => {
      const updates = computeForceEndSet(match);
      if (updates) {
        if (match.t1.score === match.t2.score) {
          toast.error("Scores are tied! Cannot end set.");
          return;
        }
        updateMatch(updates);
        toast.success("Set ended!");
      }
    };
  
    const addPoint = (team: 1 | 2, note?: string, extra?: Partial<BwfMatchState>) => {
      if (scorerLockRef.current) {
        toast.error("Another official is scoring this match", { id: "scorer-locked" });
        return;
      }
      const updates = computeAddPoint(match, team, note);
      if (!updates) return;

      const { _changeEnds, _reason, _break, _title, ...stateUpdates } = updates;
      updateMatch({ ...stateUpdates, ...extra });

      // ── Score-tap feedback: haptics + sound (#33) ──────────────────────────
      const feedback = pointFeedback(match, stateUpdates);
      if (feedback === "matchWon") playMatchWonEffect();
      else if (feedback === "milestone") playMilestoneEffect();
      else playPointEffect();

      // Club-wide alert at the half-time interval of any game and when a game is won.
      const alertMessage = practice ? null : scoreAlertMessage(match, stateUpdates);
      if (alertMessage) {
        supabase.from("site_data").upsert({
          key: "match_alert",
          value: { message: alertMessage, time: Date.now() }
        });
      }

      if (_changeEnds) {
        if (_break) startBreak(_break, _reason || "Change Ends");
        setPendingBreakAfterEnds(null);
        setChangeEndsReason(_reason || "Change Ends");
        // Games 1 and 2 take the interval without switching sides, so the
        // overlay must not claim the ends changed.
        setChangeEndsTitle(_title || "Change Ends");
        setShowChangeEnds(true);
      }
    };
  
    const deductPoint = (team: 1 | 2) => {
      const updates = computeDeductPoint(match, team);
      if (updates) updateMatch(updates);
    };

    /**
     * Undo the last thing that happened, whichever side it went to: a rally
     * (score and serve restored), a let, or — at 0-0 right after a game — the
     * game finish itself. The per-side minus buttons only correct a score.
     */
    const undoLastRally = () => {
      if (match.status !== "playing") return;
      const plan = undoLastRallyPlan(match);
      if (plan.kind === "none") {
        toast.info("Nothing to undo yet");
        return;
      }
      if (plan.kind === "let") {
        updateMatch({ pointLog: match.pointLog.slice(0, -1) });
        toast.success("Let removed");
        return;
      }
      if (plan.kind === "game") {
        undoSetFinish();
        return;
      }
      const updates = computeDeductPoint(match, plan.team);
      if (updates) {
        updateMatch(updates);
        const side = plan.team === 1 ? match.t1 : match.t2;
        toast.success(`Undid the last rally (point to ${side.teamName || side.p1Name || `side ${plan.team}`})`, { id: "undo-rally" });
      }
    };

    /** Hand the match to whoever asked for it (approve on the scorer's phone). */
    const approveHandover = async () => {
      const req = match.takeoverRequest;
      if (!req?.requesterId) return;
      const isTournament = !match.isFriendly && (match.isTournamentMatch || !!tournamentMatch);
      if (practice) {
        toast.info(PRACTICE_NOTHING_SAVED, { id: "practice-skip" });
        return;
      }
      if (!isTournament) {
        updateMatch({ takeoverRequest: { ...req, status: "approved" } });
        toast.success("Handover approved. You can close this match now.");
        return;
      }
      try {
        await MatchService.flushLiveMatches().catch(() => {});
        await transferMatchScorer(tournamentMatch?.id || match.dbId || match.id, req.requesterId);
        setScorerLock({ name: req.requesterName || "the new scorer" });
        setMatch({ ...useUmpireStore.getState().match!, takeoverRequest: undefined });
        toast.success(`Handed over to ${req.requesterName || "the new scorer"}`, {
          description: "They carry on from this score. You can close this screen.",
        });
      } catch (err) {
        toast.error("Could not hand the match over: " + errorText(err));
      }
    };

    const rejectHandover = () => {
      const req = match.takeoverRequest;
      if (!req) return;
      updateMatch({ takeoverRequest: { ...req, status: "rejected" } });
    };
  
    // ── Dismiss change ends overlay ─────────────────────────────────────────────
    const confirmChangeEnds = () => {
      setShowChangeEnds(false);
      if (pendingBreakAfterEnds !== null) {
        startBreak(pendingBreakAfterEnds, changeEndsReason);
        setPendingBreakAfterEnds(null);
      }
    };
  
    // ── Let call ───────────────────────────────────────────────────────────────
    const callLet = () => {
      const currentGame = match.t1.games + match.t2.games + 1;
      const newLog: PointLogEntry = {
        gameNum: currentGame,
        team: "let",
        t1Score: match.t1.score,
        t2Score: match.t2.score,
        serverTeam: match.serverTeam,
        note: "Let — Replay",
        ts: Date.now(),
      };
      updateMatch({ pointLog: [...match.pointLog, newLog] });
      toast.info("Let called — rally replayed");
    };
  
    // ── Service fault ──────────────────────────────────────────────────────────
    const callServiceFault = (team: 1 | 2) => {
      // Point goes to opponent; note is carried into the log entry via addPoint
      const opponentName = team === 1 ? match.t2.p1Name : match.t1.p1Name;
      addPoint(team === 1 ? 2 : 1, `Service fault — T${team}`);
      toast.warning(`Service fault — point to ${opponentName}'s side`);
    };
  
    // ── Discipline cards ───────────────────────────────────────────────────────
    const issueCard = (target: CardTarget, cardType: CardType) => {
      const newCards = { ...cards, [target]: [...cards[target], cardType] };
      setCards(newCards);
      const playerName = target === "t1p1" ? match.t1.p1Name
        : target === "t1p2" ? (match.t1.p2Name || "T1 P2")
        : target === "t2p1" ? match.t2.p1Name
        : (match.t2.p2Name || "T2 P2");
  
      if (cardType === "yellow") {
        toast.warning(`⚠️ Yellow card — Warning to ${playerName}`);
      } else if (cardType === "red") {
        toast.error(`🟥 Red card — Point awarded to opponent of ${playerName}`);
        // Red card: point to opponent team
        const opponentTeam = target.startsWith("t1") ? 2 : 1;
        addPoint(opponentTeam, `Red card — ${playerName}`, { cards: newCards });
      } else if (cardType === "black") {
        toast.error(`⬛ Black card — ${playerName} DISQUALIFIED`);
        // Match awarded to opponent
        const opponentTeam = target.startsWith("t1") ? 2 : 1;
        updateMatch({ status: "finished", winner: opponentTeam, disqualifiedTeam: target.startsWith("t1") ? 1 : 2, cards: newCards });
        setShowCardPanel(false);
        setCardTarget(null);
        return;
      }
      // Cards ride along in the live snapshot so the referee desk sees them.
      if (cardType !== "red") updateMatch({ cards: newCards });
      setShowCardPanel(false);
      setCardTarget(null);
    };
  
    // ── Retirement ─────────────────────────────────────────────────────────────
    const retireTeam = (team: 1 | 2) => {
      const winner = team === 1 ? 2 : 1;
      const loserName = team === 1
        ? match.t1.p1Name + (match.t1.p2Name ? ` / ${match.t1.p2Name}` : "")
        : match.t2.p1Name + (match.t2.p2Name ? ` / ${match.t2.p2Name}` : "");
      updateMatch({ status: "finished", winner, retiredTeam: team, disqualifiedTeam: undefined });
      toast.error(`${loserName} has retired from the match`);
      setShowRetireModal(false);
    };
  
    // ── Save match ─────────────────────────────────────────────────────────────
    const saveMatchToProfile = async () => {
      if (practice) {
        // Practice: mark it done on this screen only.
        if (match.status === "finished") {
          setHasSaved(true);
          toast.info(PRACTICE_NOTHING_SAVED, {
            id: "practice-skip",
            description: "In a real match the result would be saved now and the bracket updated.",
          });
        }
        return;
      }
      setIsSaving(true);
      try {
        if (match.status !== "finished") return;

        // Real match window, derived from the first/last scored point — used to
        // correlate Health Connect watch data instead of guessing a fixed window.
        const matchStartTs = match.pointLog.length > 0 ? match.pointLog[0].ts : Date.now();
        const matchEndTs = match.pointLog.length > 0 ? match.pointLog[match.pointLog.length - 1].ts : Date.now();

        // Tournament match path — submit to tournament_matches, no ELO impact
        if (tournamentMatch || match.isTournamentMatch || (!match.isFriendly && match.id)) {
          const matchId = tournamentMatch?.id || match.dbId || match.id;
          if (!matchId) return toast.error("Match ID missing");

          // Never save a result without a real winner: level games in edit
          // mode used to go through as a side-2 win.
          const winnerSide = savedWinnerSide(match);
          if (winnerSide === null) {
            return toast.error("Neither side has won this match yet. Check the game scores before saving.");
          }
          const scoreStr = match.setsHistory.join(", ");
          try {
            const submission = await submitTournamentMatch({
              p_match_id: matchId,
              p_winner_side: winnerSide,
              p_score: scoreStr,
              p_sets: match.setsHistory,
              p_umpire_id: userId || null,
              p_expected_revision: tournamentMatch?.result_revision ?? 0,
            });
            
            // Close UI immediately
            onMatchSaved?.(matchId, "tournament");
            toast.success(submission.applied ? "Tournament match result saved!" : "Tournament match result was already saved");
            setHasSaved(true);
            
            // Clear from live matches immediately
            await MatchService.removeLiveMatch(match.id).catch(console.error);

            // Background tasks: Notifications, edge functions, start/end times
            // "ret." / "DQ" next to the score, so a retirement doesn't read as a normal win.
            const resultNote = match.disqualifiedTeam ? "disqualified" : match.retiredTeam ? "retired" : null;
            void setTournamentMatchResultNote(matchId, resultNote).catch((noteError) => {
              console.error("Failed to record the retirement/DQ note", noteError);
            });
            void runTournamentResultSideEffects({ matchId, matchStartTs, matchEndTs, submission, match, scoreStr, userId });
          } catch (err) {
            const message = String((err instanceof Error && err.message) || err);
            if (message.includes("result_conflict") || message.includes("result_revision_conflict")) {
              try {
                const conflictCtx = await fetchTournamentMatchConflictContext({
                  matchId,
                  localRevision: tournamentMatch?.result_revision ?? 0,
                  localWinnerSide: winnerSide,
                  localScore: scoreStr,
                  localSets: match.setsHistory,
                  team1Label: match.t1.p1Name + (match.t1.p2Name ? ` & ${match.t1.p2Name}` : ""),
                  team2Label: match.t2.p1Name + (match.t2.p2Name ? ` & ${match.t2.p2Name}` : ""),
                });
                setConflictState(conflictCtx);
                toast.warning("Revision conflict detected: The server has a different result for this match.");
              } catch (ctxErr) {
                console.error("Failed to load conflict context", ctxErr);
                toast.error("This result changed on another device. Reload the match before submitting again.");
              }
            } else {
              toast.error("Failed to save tournament match: " + message);
            }
          }
          return;
        }

        // Friendly matches are not recorded anywhere: end the broadcast and close.
        setHasSaved(true);
        toast.info("Match finished. Friendly results are not saved.");
        await MatchService.removeLiveMatch(match.id).catch(console.error);
      } catch (err) {
        toast.error("Failed to save: " + (err instanceof Error ? err.message : String(err)));
      } finally {
        setIsSaving(false);
      }
    };

    const prevStatusRef = useRef(match.status);
    useEffect(() => {
      prevStatusRef.current = match.status;
    }, [match.status]);

    /**
     * Leave the match screen.
     *
     * Exiting used to delete the live snapshot unconditionally, including for a
     * match still in play. The tournament row stayed `in_progress` while the
     * only record of the score was gone, so the match sat stuck as "live" and
     * resuming it could do nothing but start again from 0-0. A match whose
     * result is not yet recorded anywhere is now left broadcasting so it can be
     * picked back up; `endBroadcast` is for the paths that really do mean to
     * end it (Cancel and Abort).
     *
     * A finished match counts as unrecorded until it is saved: the status flips
     * to "finished" the moment the last rally lands, well before the umpire
     * taps Save Result, so closing in between would have discarded a completed
     * match the same way.
     *
     * Takes an options object rather than a boolean so that passing this
     * straight to an onClick — where React supplies a MouseEvent — cannot be
     * mistaken for a request to end the broadcast.
     */
    const handleClose = (opts?: { endBroadcast?: boolean }) => {
      if (practice) {
        // Nothing was broadcast or queued: just clear this screen.
        queueMicrotask(() => {
          if (useUmpireStore.getState().matchKey === engineKey) useUmpireStore.getState().reset();
        });
        onClose();
        return;
      }
      const liveMatchId = tournamentMatch?.id || match.dbId || match.id || userId;
      const unrecorded =
        match.status === "playing" || (match.status === "finished" && !hasSaved);
      // A read-only view (someone else is scoring) leaves their broadcast alone.
      const keepAlive = unrecorded && opts?.endBroadcast !== true && !scorerLockRef.current;

      if (liveMatchId && !keepAlive && !scorerLockRef.current) {
        MatchService.removeLiveMatch(liveMatchId).catch(console.error);
      }
      if (!keepAlive || scorerLockRef.current) {
        // Nothing left to resume on this device: the next match opens clean.
        queueMicrotask(() => {
          if (useUmpireStore.getState().matchKey === engineKey) useUmpireStore.getState().reset();
        });
      }
      if (keepAlive) {
        // Make sure the last point actually reached the database before the
        // screen goes away, or resuming would replay a stale score.
        MatchService.flushLiveMatches().catch(console.error);
        if (match.status === "finished") {
          toast.warning("Result not saved — match left live so you can finish saving it", {
            duration: 6000,
          });

          // Also record in app notifications bell menu
          if (userId) {
            const t1Name = match.t1.p2Name ? `${match.t1.p1Name} & ${match.t1.p2Name}` : match.t1.p1Name;
            const t2Name = match.t2.p2Name ? `${match.t2.p1Name} & ${match.t2.p2Name}` : match.t2.p1Name;
            supabase.from("notifications").insert({
              user_id: userId,
              title: "⚠️ Match Result Unsaved",
              message: `${t1Name} vs ${t2Name}: Score completed but not submitted yet. Return to umpire desk to save.`,
              type: "ping",
              link: "/officiate",
              is_read: false,
            }).then(() => {
              window.dispatchEvent(new Event("notifications_changed"));
            }, console.error);
          }
        } else {
          toast("Match left live — resume it from the match list", { icon: "📡" });
        }
      }
      onClose();
    };

    const { resolveConflictKeepServer, resolveConflictApplyCorrection } = useScoreConflictResolution({
      conflictState,
      setConflictState,
      setIsResolvingConflict,
      setHasSaved,
      match,
      userId,
      onClearOfflineQueue,
      onMatchSaved,
      handleClose,
    });

  
    // ── Helpers ────────────────────────────────────────────────────────────────
    const { currentGameNum, serverScore, receiverScore, serverName, receiverName, isDoubles } = serveInfo(match);
    const cardBadge = (target: CardTarget) => {
      const c = cards[target];
      if (!c.length) return null;
      return { last: c[c.length - 1], count: c.length };
    };
  

  return {
    players,
    match,
    cards,
    showLog,
    showChangeEnds,
    changeEndsReason,
    changeEndsTitle,
    pendingBreakAfterEnds,
    showCardPanel,
    cardTarget,
    showRetireModal,
    isEditSetupOpen,
    showToolsMenu,
    isDirectScoreOpen,
    showFullTimer,
    directSetsText,
    directWinner,
    myBuddies,
    breakSecondsLeft,
    breakTotalSeconds,
    breakLabel,
    hasSaved,
    setMatch,
    setCards,
    setShowLog,
    setShowChangeEnds,
    setChangeEndsReason,
    setPendingBreakAfterEnds,
    setShowCardPanel,
    setCardTarget,
    setShowRetireModal,
    setIsEditSetupOpen,
    setShowToolsMenu,
    setIsDirectScoreOpen,
    setShowFullTimer,
    setDirectSetsText,
    setDirectWinner,
    setBreakSecondsLeft,
    setBreakTotalSeconds,
    setBreakLabel,
    updateMatch,
    startMatch,
    startTournamentMatch,
    handleEditSet,
    reopenSet,
    addPoint,
    deductPoint,
    forceEndSet,
    undoSetFinish,
    deleteSet,
    confirmChangeEnds,
    callLet,
    callServiceFault,
    issueCard,
    retireTeam,
    saveMatchToProfile,
    handleClose,
    getName,
    getGender,
    deduceCategory,
    startBreak,
    endBreak,
    selectedPlayerIds,
    buddyCheckPassed,
    isDoubles,
    serverName,
    receiverName,
    currentGameNum,
    serverScore,
    receiverScore,
    cardBadge,
    isSaving,
    conflictState,
    setConflictState,
    isResolvingConflict,
    resolveConflictKeepServer,
    resolveConflictApplyCorrection,
    canCorrectMatch: isAdmin || isRoleUmpire || isTournamentUmpire || Boolean(tournamentMatch?.umpired_by === userId),
    undoLastRally,
    scorerLock,
    handoverRequested,
    requestHandover,
    takeOverNow,
    approveHandover,
    rejectHandover,
    practice,
  };
}
