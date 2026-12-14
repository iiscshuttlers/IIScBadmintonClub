import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Capacitor } from "@capacitor/core";
import { WidgetManager } from "@/lib/widgetManager";
import type { BwfMatchState, MatchEditState } from "@/types/umpire";
import type { TournamentMatchForUmpire } from "./UmpireTournamentTab";
import { PRACTICE_NOTHING_SAVED, useUmpireState } from "@/hooks/useUmpireState";
import { useOfflineUmpireSync } from "@/hooks/useOfflineUmpireSync";
import { useUmpireKeyboard } from "@/hooks/useUmpireKeyboard";
import { UmpireSetupScreen } from "./UmpireSetupScreen";
import { UmpireScoringScreen } from "./UmpireScoringScreen";
import { ShieldOff } from "lucide-react";

/**
 * Buttons on the scoring screen that talk to the server by themselves (not
 * through useUmpireState): "Push Score" sends the score to everyone's phones,
 * "Abort" resets the match row. Practice swallows their taps.
 */
const PRACTICE_BLOCKED_BUTTONS = [/push score/i, /^\s*abort/i];

export function UmpireEngine({
  userId,
  userEmail,
  userName,
  isTournamentUmpire = false,
  onClose,
  initialMatchState,
  tournamentMatch,
  practice = false,
}: {
  userId: string;
  userEmail: string;
  userName: string;
  isTournamentUmpire?: boolean;
  onClose: () => void;
  initialMatchState?: BwfMatchState | MatchEditState | null;
  tournamentMatch?: TournamentMatchForUmpire | null;
  /** Umpire training: score as usual, write nothing to the server (useUmpireState `practice`). */
  practice?: boolean;
}) {
  // (Phone motion tracking lived here; it could never be switched on and was removed.)
  const hasAutoSavedRef = useRef(false);

  // Practice gets its own queue owner, so it never flushes (or adds to) the
  // umpire's real offline scores.
  const offlineSync = useOfflineUmpireSync(practice ? `practice:${userId}` : userId);

  const umpireState = useUmpireState({
    userId,
    userEmail,
    userName,
    isTournamentUmpire,
    friendlyOnly: !isTournamentUmpire,
    initialMatchState,
    tournamentMatch,
    onClose,
    onClearOfflineQueue: offlineSync.clearMatchFromQueue,
    practice,
  });

  useEffect(() => {
    if (practice) return;
    if (!offlineSync.isOffline || umpireState.match.status === "setup") return;
    const matchId = tournamentMatch?.id || umpireState.match.id || umpireState.match.dbId;
    if (!matchId) return;

    const timeoutId = window.setTimeout(() => {
      offlineSync.queueMatchStateUpdate(matchId, umpireState.match).catch(() => {
        toast.error("Could not save the score on this device");
      });
    }, 150);

    return () => window.clearTimeout(timeoutId);
  }, [practice, offlineSync.isOffline, offlineSync.queueMatchStateUpdate, tournamentMatch?.id, umpireState.match]);

  const {
    players, match, cards, showLog, showChangeEnds, changeEndsReason, changeEndsTitle,
    showCardPanel, cardTarget, showRetireModal,
    isEditSetupOpen, isDirectScoreOpen,
    directSetsText, directWinner, breakSecondsLeft, breakTotalSeconds, breakLabel, hasSaved,
    setMatch, setShowLog, setShowChangeEnds,
    setShowCardPanel, setCardTarget, setShowRetireModal,
    setIsEditSetupOpen, setIsDirectScoreOpen,
    setDirectSetsText, setDirectWinner,
    updateMatch, startMatch, startTournamentMatch, handleEditSet, reopenSet, deleteSet, addPoint, deductPoint, forceEndSet,
    confirmChangeEnds, callLet, callServiceFault, issueCard, retireTeam, saveMatchToProfile,
    handleClose, getName, deduceCategory, startBreak, endBreak,
    selectedPlayerIds, buddyCheckPassed, serverName: _sn, receiverName: _rn,
    currentGameNum, isSaving,
    conflictState, isResolvingConflict, resolveConflictKeepServer, resolveConflictApplyCorrection, canCorrectMatch, setConflictState,
    undoLastRally, scorerLock, handoverRequested, requestHandover, takeOverNow, approveHandover, rejectHandover,
  } = umpireState;

  // Keyboards
  useUmpireKeyboard({
    enabled: match.status === "playing",
    onAddPointTeam1: () => addPoint(1),
    onAddPointTeam2: () => addPoint(2),
    onDeductPointTeam1: () => deductPoint(1),
    onDeductPointTeam2: () => deductPoint(2),
    onCallLet: callLet,
    onCallServiceFault: () => callServiceFault(match.serverTeam),
  });

  useEffect(() => {
    let timeoutId: NodeJS.Timeout;
    let fallbackId: NodeJS.Timeout;
    if (match.status === "playing") {
      hasAutoSavedRef.current = false;
      toast.dismiss("auto-save");
    } else if (practice) {
      // Practice: "saving" only marks it done on this screen and says nothing was saved.
      if (match.status === "finished" && !hasSaved && !hasAutoSavedRef.current) {
        hasAutoSavedRef.current = true;
        saveMatchToProfile();
      }
    } else if (scorerLock) {
      // Read-only: the real scorer saves the result.
    } else if (match.status === "finished" && !hasSaved && !isSaving && !hasAutoSavedRef.current) {
      hasAutoSavedRef.current = true;

      toast("Match Finished!", {
        id: "auto-save",
        description: "Auto-saving in 3 seconds...",
        duration: 3500,
        action: {
          label: "Undo",
          onClick: () => {
            clearTimeout(timeoutId);
            updateMatch({ status: "playing" });
            hasAutoSavedRef.current = false;
          }
        }
      });

      timeoutId = setTimeout(() => {
        saveMatchToProfile();
      }, 3000);
    } else if (match.status === "finished" && !hasSaved && !isSaving) {
      fallbackId = setTimeout(() => {
        saveMatchToProfile();
      }, 30000);
    }
    return () => { clearTimeout(timeoutId); clearTimeout(fallbackId); };
  }, [practice, match.status, hasSaved, isSaving, saveMatchToProfile, updateMatch, scorerLock]);

  useEffect(() => {
    const onVisChange = () => {
      if (practice) return;
      if (document.visibilityState === "hidden" && match.status === "finished" && !hasSaved && !isSaving && !scorerLock) {
        saveMatchToProfile();
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => document.removeEventListener("visibilitychange", onVisChange);
  }, [practice, match.status, hasSaved, isSaving, saveMatchToProfile, scorerLock]);

  useEffect(() => {
    // The home-screen widget shows real matches only.
    if (practice || !Capacitor.isNativePlatform() || match?.status !== "playing") return;
    const t1Label = match.t1.teamName || match.t1.p1Name;
    const t2Label = match.t2.teamName || match.t2.p1Name;

    WidgetManager.updateWidget({
      title: match.tournament || "IISc Badminton",
      team1: t1Label,
      score1: String(match.t1.score),
      team2: t2Label,
      score2: String(match.t2.score),
    }).catch(console.error);
  }, [practice, match?.t1.score, match?.t2.score, match?.status, match?.tournament, match.t1.teamName, match.t1.p1Name, match.t2.teamName, match.t2.p1Name]);

  const friendlyOnly = !isTournamentUmpire;

  // Practice: swallow taps on the buttons that would talk to the server
  // themselves. Capture phase, so their own handlers never run (React
  // events bubble through portals, so the full-screen board is covered too).
  const guardPracticeTaps = (event: React.MouseEvent) => {
    const button = (event.target as HTMLElement | null)?.closest?.("button");
    const label = button?.textContent ?? "";
    if (!button || !PRACTICE_BLOCKED_BUTTONS.some((re) => re.test(label))) return;
    event.preventDefault();
    event.stopPropagation();
    toast.info(PRACTICE_NOTHING_SAVED, {
      id: "practice-skip",
      description: /push/i.test(label)
        ? "In a real match this sends the score to everyone's phones."
        : "In a real match this cancels the live score and puts the match back on the schedule.",
    });
  };

  const practiceBanner = practice ? (
    <div
      role="status"
      className="flex items-center justify-center gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-black text-warning"
    >
      <ShieldOff className="w-4 h-4 shrink-0" aria-hidden />
      {PRACTICE_NOTHING_SAVED}
    </div>
  ) : null;

  if (match.status === "setup") {
    return (
      <div className="relative max-w-xl mx-auto" onClickCapture={practice ? guardPracticeTaps : undefined}>
        {practiceBanner}
        <UmpireSetupScreen
          tournamentMatch={tournamentMatch}
          match={match}
          setMatch={setMatch}
          players={players}
          friendlyOnly={friendlyOnly}
          isEditSetupOpen={isEditSetupOpen}
          setIsEditSetupOpen={setIsEditSetupOpen}
          handleClose={handleClose}
          getName={getName}
          deduceCategory={deduceCategory}
          startMatch={startMatch}
          startTournamentMatch={startTournamentMatch}
          buddyCheckPassed={buddyCheckPassed}
          selectedPlayerIds={selectedPlayerIds}
        />
      </div>
    );
  }

  const scoring = (
    <>
      <UmpireScoringScreen
        match={match}
        cards={cards}
        updateMatch={updateMatch}
        addPoint={addPoint}
        deductPoint={deductPoint}
        forceEndSet={forceEndSet}
        reopenSet={reopenSet}
        deleteSet={deleteSet}
        handleEditSet={handleEditSet}
        callLet={callLet}
        callServiceFault={callServiceFault}
        issueCard={issueCard}
        retireTeam={retireTeam}
        saveMatchToProfile={saveMatchToProfile}
        handleClose={handleClose}
        startBreak={startBreak}
        endBreak={endBreak}
        isSaving={isSaving}
        hasSaved={hasSaved}
        isSyncing={isSaving}
        tournamentMatch={tournamentMatch}
        offlineSync={offlineSync}
        showChangeEnds={showChangeEnds}
        changeEndsReason={changeEndsReason}
        changeEndsTitle={changeEndsTitle}
        confirmChangeEnds={confirmChangeEnds}
        showCardPanel={showCardPanel}
        setShowCardPanel={setShowCardPanel}
        cardTarget={cardTarget}
        setCardTarget={setCardTarget}
        showRetireModal={showRetireModal}
        setShowRetireModal={setShowRetireModal}
        isDirectScoreOpen={isDirectScoreOpen}
        setIsDirectScoreOpen={setIsDirectScoreOpen}
        directWinner={directWinner}
        setDirectWinner={setDirectWinner}
        directSetsText={directSetsText}
        setDirectSetsText={setDirectSetsText}
        showLog={showLog}
        setShowLog={setShowLog}
        breakSecondsLeft={breakSecondsLeft}
        breakTotalSeconds={breakTotalSeconds}
        breakLabel={breakLabel}
        currentGameNum={currentGameNum}
        setIsEditSetupOpen={setIsEditSetupOpen}
        conflictState={conflictState}
        isResolvingConflict={isResolvingConflict}
        canCorrectMatch={canCorrectMatch}
        onKeepServerResult={resolveConflictKeepServer}
        onApplyCorrection={resolveConflictApplyCorrection}
        onCloseConflictModal={() => setConflictState(null)}
        undoLastRally={undoLastRally}
        scorerLock={scorerLock}
        handoverRequested={handoverRequested}
        requestHandover={requestHandover}
        takeOverNow={takeOverNow}
        approveHandover={approveHandover}
        rejectHandover={rejectHandover}
        practice={practice}
      />

      {isEditSetupOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end p-2 sm:p-4 bg-background/80 backdrop-blur-sm"
          onClick={() => setIsEditSetupOpen(false)}
        >
          <div
            className="w-full max-w-xl mx-auto max-h-[85vh] overflow-y-auto custom-scrollbar animate-in slide-in-from-bottom duration-300 rounded-3xl"
            onClick={e => e.stopPropagation()}
          >
            <UmpireSetupScreen
              tournamentMatch={tournamentMatch}
              match={match}
              setMatch={setMatch}
              players={players}
              friendlyOnly={friendlyOnly}
              isEditSetupOpen={isEditSetupOpen}
              setIsEditSetupOpen={setIsEditSetupOpen}
              handleClose={handleClose}
              getName={getName}
              deduceCategory={deduceCategory}
              startMatch={startMatch}
              startTournamentMatch={startTournamentMatch}
              buddyCheckPassed={buddyCheckPassed}
              selectedPlayerIds={selectedPlayerIds}
            />
          </div>
        </div>
      )}
    </>
  );

  if (!practice) return scoring;
  return (
    <div onClickCapture={guardPracticeTaps}>
      <div className="px-2 pt-2 sm:px-4">{practiceBanner}</div>
      {scoring}
    </div>
  );
}
