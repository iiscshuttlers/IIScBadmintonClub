import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Timer, Undo2 } from "lucide-react";
import { CourtVisual } from "./CourtVisual";
import { ChangeEndsModal, DisciplineCardModal, RetireModal, DirectScoreModal, ConfirmActionModal } from "./MatchModals";
import { ScoreConflictModal } from "./ScoreConflictModal";
import type { UmpireScoringScreenProps } from "./scoring-screen/types";
import { ScoringHeader } from "./scoring-screen/ScoringHeader";
import { FinishedPanel } from "./scoring-screen/FinishedPanel";
import { BreakTimerBanner, ScoreCards } from "./scoring-screen/ScoreBoard";
import { ControlTabs, MoreActions, SettingsActions } from "./scoring-screen/ControlPanels";
import { SetsHistoryTable } from "./scoring-screen/SetsHistoryTable";
import { MatchActionDock, PointLog, TakeoverRequestModal } from "./scoring-screen/MatchFooter";
import { FullScreenScoring } from "./scoring-screen/FullScreenScoring";
import { ScorerLockBanner } from "./scoring-screen/ScorerLockBanner";
import { useFullScreenScoring } from "@/hooks/umpire/useFullScreenScoring";
import { useScreenWakeLock } from "@/hooks/umpire/useScreenWakeLock";
export type { UmpireScoringScreenProps } from "./scoring-screen/types";

export function UmpireScoringScreen({
  match,
  cards,
  updateMatch,
  addPoint,
  deductPoint,
  forceEndSet,
  reopenSet,
  deleteSet,
  handleEditSet,
  callLet,
  callServiceFault,
  issueCard,
  retireTeam,
  saveMatchToProfile,
  handleClose,
  startBreak,
  endBreak,
  isSaving,
  hasSaved,
  isSyncing = false,
  tournamentMatch,
  offlineSync,
  showChangeEnds,
  changeEndsReason,
  changeEndsTitle,
  confirmChangeEnds,
  showCardPanel,
  setShowCardPanel,
  cardTarget,
  setCardTarget,
  showRetireModal,
  setShowRetireModal,
  isDirectScoreOpen,
  setIsDirectScoreOpen,
  directWinner,
  setDirectWinner,
  directSetsText,
  setDirectSetsText,
  showLog,
  setShowLog,
  breakSecondsLeft,
  breakTotalSeconds,
  breakLabel,
  currentGameNum,
  setIsEditSetupOpen,
  conflictState,
  isResolvingConflict = false,
  canCorrectMatch = false,
  onKeepServerResult,
  onApplyCorrection,
  onCloseConflictModal,
  undoLastRally,
  scorerLock,
  handoverRequested,
  requestHandover,
  takeOverNow,
  approveHandover,
  rejectHandover,
  practice = false,
}: UmpireScoringScreenProps) {
  const playing = match.status === "playing";
  // The phone stays awake while a match is in play.
  useScreenWakeLock(playing);
  const fullScreen = useFullScreenScoring(playing);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    confirmColor?: string;
  } | null>(null);

  const [showSettings, setShowSettings] = useState(false);
  const [showBreak, setShowBreak] = useState(false);
  const [showMore, setShowMore] = useState(false);

  // BWF 25-second rally timer — resets on every point scored
  const [rallyTimer, setRallyTimer] = useState<number | null>(null);
  const prevTotalScore = useRef<number | null>(null);

  useEffect(() => {
    if (!match || match.status !== "playing") {
      setRallyTimer(null);
      return;
    }
    const total = match.t1.score + match.t2.score;
    if (prevTotalScore.current !== null && total !== prevTotalScore.current) {
      setRallyTimer(25);
    }
    prevTotalScore.current = total;
  }, [match?.t1.score, match?.t2.score, match?.status]);

  useEffect(() => {
    if (rallyTimer === null) return;
    const iv = setInterval(() => setRallyTimer((t) => (t ?? 0) - 1), 1000);
    return () => clearInterval(iv);
  }, [rallyTimer !== null]);

  const sideIsDoubles = (side?: { p2Id?: string; p2Name?: string }) => !!(side?.p2Id || side?.p2Name);
  const lockBanner = scorerLock ? (
    <ScorerLockBanner
      name={scorerLock.name}
      handoverRequested={handoverRequested}
      onRequest={requestHandover}
      onTakeOver={takeOverNow}
      onLeave={() => handleClose()}
    />
  ) : null;
  const servingTeamIsDoubles = sideIsDoubles(match?.serverTeam === 1 ? match?.t1 : match?.t2);
  const receivingTeamIsDoubles = sideIsDoubles(match?.serverTeam === 1 ? match?.t2 : match?.t1);

  // Dialogs shown over either layout.
  const overlays = (
    <>
      {/* ── Change Ends Overlay ── */}
      {showChangeEnds && (
        <ChangeEndsModal reason={changeEndsReason} title={changeEndsTitle} onConfirm={confirmChangeEnds} />
      )}

      {/* ── Cards Panel Overlay ── */}
      {showCardPanel && (
        <DisciplineCardModal
          match={match}
          cards={cards}
          cardTarget={cardTarget}
          setCardTarget={setCardTarget}
          onClose={() => { setShowCardPanel(false); setCardTarget(null); }}
          onIssueCard={issueCard}
        />
      )}

      {/* ── Retirement Modal ── */}
      {showRetireModal && (
        <RetireModal match={match} onRetire={retireTeam} onClose={() => setShowRetireModal(false)} />
      )}

      {/* ── Direct Score Modal ── */}
      {isDirectScoreOpen && (
        <DirectScoreModal
          directWinner={directWinner}
          setDirectWinner={setDirectWinner}
          directSetsText={directSetsText}
          setDirectSetsText={setDirectSetsText}
          onSave={() => {
            updateMatch({
              status: "finished",
              winner: directWinner,
              setsHistory: directSetsText.split(",").map(s => s.trim()).filter(s => s !== "0-0" && s !== "-"),
            });
            setIsDirectScoreOpen(false);
          }}
          onClose={() => setIsDirectScoreOpen(false)}
          match={match}
        />
      )}

      {confirmAction && (
        <ConfirmActionModal
          {...confirmAction}
          onClose={() => setConfirmAction(null)}
        />
      )}

      {/* ── Score Revision Conflict Modal ── */}
      {conflictState && (
        <ScoreConflictModal
          conflict={conflictState}
          isOpen={Boolean(conflictState)}
          canCorrect={Boolean(canCorrectMatch)}
          isResolving={isResolvingConflict}
          onKeepServerResult={onKeepServerResult || (() => {})}
          onApplyCorrection={onApplyCorrection || (() => {})}
          onClose={onCloseConflictModal || (() => {})}
        />
      )}

      {/* ── Takeover Request Modal ── */}
      {match.takeoverRequest?.status === "pending" && !scorerLock && (
        <TakeoverRequestModal match={match} updateMatch={updateMatch} onApprove={approveHandover} onReject={rejectHandover} />
      )}
    </>
  );

  // Optional full-screen layout, rendered on top of the page (a portal, so no
  // page transform or bottom bar can get in its way).
  if (fullScreen.isOn && typeof document !== "undefined") {
    return createPortal(
      <div className="text-on-accent">
        <FullScreenScoring
          match={match}
          currentGameNum={currentGameNum}
          isSyncing={isSyncing}
          addPoint={addPoint}
          undoLastRally={undoLastRally}
          callLet={callLet}
          callServiceFault={callServiceFault}
          breakSecondsLeft={breakSecondsLeft}
          endBreak={endBreak}
          onExit={fullScreen.exit}
          scorerLock={scorerLock}
          handoverRequested={handoverRequested}
          requestHandover={requestHandover}
          takeOverNow={takeOverNow}
          onLeave={() => { fullScreen.exit(); handleClose(); }}
        />
        {/* Above the full-screen layout and the app bar (z-9999), below toasts. */}
        <div className="relative z-[10060]">{overlays}</div>
      </div>,
      document.body,
    );
  }

  return (
    <div className="bg-gradient-to-b from-background via-card to-background border border-border/50 rounded-[2rem] p-3 sm:p-6 text-on-accent max-w-4xl lg:max-w-5xl mx-auto shadow-2xl shadow-media/40 relative overflow-hidden">
      <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-primary via-info to-primary bg-[length:200%_100%] animate-[shimmer_3s_ease-in-out_infinite]" />

      {overlays}

      {/* ── Header Area ── */}
      <ScoringHeader match={match} currentGameNum={currentGameNum} handleClose={handleClose} offlineSync={offlineSync} onFullScreen={fullScreen.enter} />

      {lockBanner}

      {/* ── Finished Screen ── */}
      {match.status === "finished" ? (
        <FinishedPanel
          practice={practice}
          match={match}
          updateMatch={updateMatch}
          saveMatchToProfile={saveMatchToProfile}
          handleClose={handleClose}
          isSaving={isSaving}
          hasSaved={hasSaved}
          setDirectSetsText={setDirectSetsText}
          setDirectWinner={setDirectWinner}
          setIsDirectScoreOpen={setIsDirectScoreOpen}
          setConfirmAction={setConfirmAction}
        />
      ) : (
        <>
          {/* ── Break Timer Banner ── */}
          {breakSecondsLeft !== null && (
            <BreakTimerBanner breakSecondsLeft={breakSecondsLeft} breakTotalSeconds={breakTotalSeconds} breakLabel={breakLabel} endBreak={endBreak} />
          )}

          {/* ── Score Cards ── */}
          <ScoreCards match={match} cards={cards} isSyncing={isSyncing || Boolean(scorerLock)} addPoint={addPoint} deductPoint={deductPoint} />

          {/* ── Undo last rally: whichever side won it ── */}
          {undoLastRally && (
            <div className="mt-2 flex justify-center">
              <button
                type="button"
                onClick={undoLastRally}
                disabled={Boolean(scorerLock) || match.pointLog.length === 0 && match.setsHistory.length === 0}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border-strong bg-card px-4 text-sm font-black text-foreground shadow-sm transition active:scale-95 disabled:opacity-40"
                data-testid="btn-undo-rally"
              >
                <Undo2 className="h-4 w-4" aria-hidden /> Undo last rally
              </button>
            </div>
          )}

          {/* ── Score Announcement ── */}
          <div className="flex items-center justify-center gap-2 mt-3 sm:mt-4 px-4 py-2 sm:py-2.5 mx-auto w-fit rounded-2xl bg-foreground/[0.04] border border-foreground/[0.06] backdrop-blur-sm">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-opacity duration-300 ${match.serverTeam === 1 ? "bg-team-1 animate-pulse" : "bg-transparent"}`} />
            <span className="text-team-1 text-[10px] sm:text-[11px] font-black uppercase tracking-wider truncate max-w-[80px] sm:max-w-none">
              {match.t1.p2Name ? `${match.t1.p1Name} / ${match.t1.p2Name}` : match.t1.p1Name}
            </span>
            <span className="text-team-1 text-base sm:text-lg font-black tabular-nums">{match.t1.score}</span>
            <span className="text-muted-foreground text-xs font-black">—</span>
            <span className="text-team-2 text-base sm:text-lg font-black tabular-nums">{match.t2.score}</span>
            <span className="text-team-2 text-[10px] sm:text-[11px] font-black uppercase tracking-wider truncate max-w-[80px] sm:max-w-none">
              {match.t2.p2Name ? `${match.t2.p1Name} / ${match.t2.p2Name}` : match.t2.p1Name}
            </span>
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-opacity duration-300 ${match.serverTeam === 2 ? "bg-team-2 animate-pulse" : "bg-transparent"}`} />
            {match.setsHistory.length > 0 && <span className="text-[10px] sm:text-[10px] font-bold text-muted-foreground ml-1">({match.setsHistory.join(", ")})</span>}
          </div>

          {/* ── BWF 25s Rally Timer ── */}
          {rallyTimer !== null && (
            <div className="flex justify-center mt-1.5">
              <span className={`text-xs font-mono font-black tabular-nums ${
                rallyTimer > 5 ? "text-muted-foreground" : rallyTimer > 0 ? "text-warning" : "text-danger animate-pulse"
              }`}>
                {rallyTimer}s
              </span>
            </div>
          )}

          {/* ── Court Visual ── */}
          <div className="flex justify-center mt-2 sm:mt-3">
            <CourtVisual
              serverTeam={match.serverTeam}
              serverPlayerIndex={match.serverPlayerIndex}
              receiverPlayerIndex={match.receiverPlayerIndex}
              t1RightCourt={match.t1RightCourt}
              t2RightCourt={match.t2RightCourt}
              t1Name={match.t1.p1Name}
              t2Name={match.t2.p1Name}
              t1P2Name={match.t1.p2Name}
              t2P2Name={match.t2.p2Name}
              t1Score={match.t1.score}
              t2Score={match.t2.score}
              isDoubles={sideIsDoubles(match.t1) || sideIsDoubles(match.t2)}
              endsSwapped={match.endsSwapped}
            />
          </div>

          {/* ── 3-Tab Controls Row ── */}
          <div className="mt-3 sm:mt-4">
            <ControlTabs
              showSettings={showSettings}
              setShowSettings={setShowSettings}
              showBreak={showBreak}
              setShowBreak={setShowBreak}
              showMore={showMore}
              setShowMore={setShowMore}
              breakSecondsLeft={breakSecondsLeft}
            />

            <div className={`transition-all duration-300 overflow-hidden ${showSettings || showBreak || showMore ? "max-h-[500px] opacity-100 mt-2" : "max-h-0 opacity-0 mt-0"}`}>
              <div className={`rounded-2xl border bg-foreground/[0.02] backdrop-blur-sm p-2 pt-2.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 ${showBreak && breakSecondsLeft !== null ? "border-warning/30 shadow-[0_0_15px_color-mix(in_srgb,var(--warning)_5%,transparent)]" : "border-foreground/[0.06]"}`}>
                {showSettings && (
                  <SettingsActions
                    practice={practice}
                    match={match}
                    tournamentMatch={tournamentMatch}
                    updateMatch={updateMatch}
                    servingTeamIsDoubles={servingTeamIsDoubles}
                    receivingTeamIsDoubles={receivingTeamIsDoubles}
                    setIsDirectScoreOpen={setIsDirectScoreOpen}
                    setIsEditSetupOpen={setIsEditSetupOpen}
                  />
                )}

                {showBreak && (
                  <>
                    {[["30s", 30, "Short Break"], ["1 min", 60, "1-min Interval"], ["90s", 90, "Set 1→2 Interval"], ["2 min", 120, "Set 2→3 Interval"]].map(([label, secs, lbl]) => (
                      <button
                        key={label as string}
                        onClick={() => startBreak(secs as number, lbl as string)}
                        className={`py-2.5 font-bold text-[10px] sm:text-xs rounded-xl transition-all flex justify-center items-center gap-1.5 ${
                          breakTotalSeconds === secs
                            ? "bg-warning/15 border border-warning/30 text-warning shadow-[0_0_12px_color-mix(in_srgb,var(--warning)_10%,transparent)]"
                            : "bg-foreground/[0.03] hover:bg-warning/10 border border-foreground/[0.06] hover:border-warning/30 text-muted-foreground hover:text-warning"
                        }`}
                      >
                        <Timer className="w-3.5 h-3.5 shrink-0" />{label as string}
                      </button>
                    ))}
                  </>
                )}

                {showMore && (
                  <MoreActions
                    practice={practice}
                    match={match}
                    tournamentMatch={tournamentMatch}
                    forceEndSet={forceEndSet}
                    callLet={callLet}
                    callServiceFault={callServiceFault}
                    setShowCardPanel={setShowCardPanel}
                    setCardTarget={setCardTarget}
                    setShowRetireModal={setShowRetireModal}
                    showLog={showLog}
                    setShowLog={setShowLog}
                    handleClose={handleClose}
                    setConfirmAction={setConfirmAction}
                  />
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── Sets History & Editing ── */}
      {match.setsHistory.length > 0 && (
        <SetsHistoryTable match={match} handleEditSet={handleEditSet} reopenSet={reopenSet} deleteSet={deleteSet} />
      )}

      {/* ── Point-by-Point Log ── */}
      {match.status === "playing" && showLog && (
        <PointLog match={match} />
      )}

      {/* ── Match Action Buttons (Bottom Dock) ── */}
      {match.status === "playing" && (
        <MatchActionDock match={match} tournamentMatch={tournamentMatch} updateMatch={updateMatch} setConfirmAction={setConfirmAction} practice={practice} />
      )}

    </div>
  );
}
