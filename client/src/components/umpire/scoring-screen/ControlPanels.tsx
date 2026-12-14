import type { ConfirmActionState, UmpireScoringScreenProps } from "./types";
import {
  Plus,
  Settings,
  Shuffle,
  Timer,
  Repeat,
  Camera,
  BookOpen,
  MoreHorizontal,
  ArrowLeftRight,
  Flag,
  AlertTriangle,
  X,
} from "lucide-react";
import { umpireService } from "@/services/umpireService";

/** Settings / Break / More tab buttons; opening one closes the others. */
export function ControlTabs({
  showSettings,
  setShowSettings,
  showBreak,
  setShowBreak,
  showMore,
  setShowMore,
  breakSecondsLeft,
}: Pick<UmpireScoringScreenProps, "breakSecondsLeft"> & {
  showSettings: boolean;
  setShowSettings: React.Dispatch<React.SetStateAction<boolean>>;
  showBreak: boolean;
  setShowBreak: React.Dispatch<React.SetStateAction<boolean>>;
  showMore: boolean;
  setShowMore: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  return (
    <div className="flex gap-1.5 w-full">
      <button
        onClick={() => { setShowSettings(!showSettings); setShowBreak(false); setShowMore(false); }}
        className={`flex-1 flex flex-col items-center justify-center py-2 sm:py-2.5 px-1 rounded-xl border backdrop-blur-sm transition-all overflow-hidden ${
          showSettings ? "bg-foreground/[0.08] border-foreground/[0.15] shadow-inner" : "bg-foreground/[0.02] border-foreground/[0.05] hover:bg-foreground/[0.05]"
        }`}
      >
        <div className="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 w-full">
          <Settings className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${showSettings ? "text-soft" : "text-muted-foreground"}`} />
          <span className={`text-[8.5px] sm:text-[11px] font-black uppercase tracking-wider sm:tracking-widest truncate ${showSettings ? "text-foreground" : "text-muted-foreground"}`}>Settings</span>
        </div>
      </button>

      <button
        onClick={() => { setShowBreak(!showBreak); setShowSettings(false); setShowMore(false); }}
        className={`flex-1 flex flex-col items-center justify-center py-2 sm:py-2.5 px-1 rounded-xl border backdrop-blur-sm transition-all overflow-hidden ${
          breakSecondsLeft !== null
            ? showBreak ? "bg-warning/20 border-warning/50 shadow-[0_0_15px_color-mix(in_srgb,var(--warning)_20%,transparent)]" : "bg-warning/[0.08] border-warning/30 hover:bg-warning/15"
            : showBreak ? "bg-foreground/[0.08] border-foreground/[0.15] shadow-inner" : "bg-foreground/[0.02] border-foreground/[0.05] hover:bg-foreground/[0.05]"
        }`}
      >
        <div className="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 w-full">
          <Timer className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${breakSecondsLeft !== null ? "text-warning animate-pulse" : showBreak ? "text-soft" : "text-muted-foreground"}`} />
          <span className={`text-[8.5px] sm:text-[11px] font-black uppercase tracking-wider sm:tracking-widest truncate ${breakSecondsLeft !== null ? "text-warning" : showBreak ? "text-foreground" : "text-muted-foreground"}`}>
            Break {breakSecondsLeft !== null && <span className="text-[10px] sm:text-[10px] text-warning/80 tracking-normal normal-case ml-0.5">({breakSecondsLeft < 0 ? "-" : ""}{Math.floor(Math.abs(breakSecondsLeft) / 60).toString().padStart(2, "0")}:{(Math.abs(breakSecondsLeft) % 60).toString().padStart(2, "0")})</span>}
          </span>
        </div>
      </button>

      <button
        onClick={() => { setShowMore(!showMore); setShowSettings(false); setShowBreak(false); }}
        className={`flex-1 flex flex-col items-center justify-center py-2 sm:py-2.5 px-1 rounded-xl border backdrop-blur-sm transition-all overflow-hidden ${
          showMore ? "bg-foreground/[0.08] border-foreground/[0.15] shadow-inner" : "bg-foreground/[0.02] border-foreground/[0.05] hover:bg-foreground/[0.05]"
        }`}
      >
        <div className="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 w-full">
          <MoreHorizontal className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${showMore ? "text-soft" : "text-muted-foreground"}`} />
          <span className={`text-[8.5px] sm:text-[11px] font-black uppercase tracking-wider sm:tracking-widest truncate ${showMore ? "text-foreground" : "text-muted-foreground"}`}>More</span>
        </div>
      </button>
    </div>
  );
}

/** "Settings" tab: swap ends, switch / swap server and receiver, direct score, setup, broadcast. */
export function SettingsActions({
  match,
  tournamentMatch,
  updateMatch,
  servingTeamIsDoubles,
  receivingTeamIsDoubles,
  setIsDirectScoreOpen,
  setIsEditSetupOpen,
  practice = false,
}: Pick<UmpireScoringScreenProps, "match" | "tournamentMatch" | "updateMatch" | "setIsDirectScoreOpen" | "setIsEditSetupOpen" | "practice"> & {
  servingTeamIsDoubles: boolean;
  receivingTeamIsDoubles: boolean;
}) {
  return (
    <>
      <button onClick={() => updateMatch({ endsSwapped: !match.endsSwapped })} className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-foreground/[0.08] text-soft font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-foreground/[0.06] hover:border-foreground/[0.12] transition">
        <ArrowLeftRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> Swap Ends
      </button>
      <button onClick={() => updateMatch({ serverTeam: match.serverTeam === 1 ? 2 : 1, serverPlayerIndex: 0, receiverPlayerIndex: 0 })} className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-foreground/[0.08] text-soft font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-foreground/[0.06] hover:border-foreground/[0.12] transition">
        <Shuffle className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> Switch Server
      </button>
      {servingTeamIsDoubles && (
        <button
          onClick={() => {
            const flip = (v: 0 | 1 | undefined) => ((v ?? 0) === 0 ? 1 : 0) as 0 | 1;
            updateMatch({
              serverPlayerIndex: match.serverPlayerIndex === 0 ? 1 : 0,
              ...(match.serverTeam === 1
                ? { t1RightCourt: flip(match.t1RightCourt) }
                : { t2RightCourt: flip(match.t2RightCourt) }),
            });
          }}
          className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-foreground/[0.08] text-soft font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-foreground/[0.06] hover:border-foreground/[0.12] transition"
        >
          <Repeat className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> Swap Server Player
        </button>
      )}
      {receivingTeamIsDoubles && (
        <button
          onClick={() => {
            const flip = (v: 0 | 1 | undefined) => ((v ?? 0) === 0 ? 1 : 0) as 0 | 1;
            const nextReceiver = (match.receiverPlayerIndex === 0 ? 1 : 0) as 0 | 1;
            updateMatch({
              receiverPlayerIndex: nextReceiver,
              ...(match.serverTeam === 1
                ? { t2RightCourt: flip(match.t2RightCourt) }
                : { t1RightCourt: flip(match.t1RightCourt) }),
            });
          }}
          className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-warning/10 text-soft hover:text-warning font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-foreground/[0.06] hover:border-warning/30 transition"
        >
          <Repeat className="w-3.5 h-3.5 text-warning shrink-0" /> Swap Receiver
        </button>
      )}
      <button onClick={() => setIsDirectScoreOpen(true)} className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-foreground/[0.08] text-soft font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-foreground/[0.06] hover:border-foreground/[0.12] transition">
        <Flag className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> Direct Score
      </button>
      <button onClick={() => setIsEditSetupOpen(true)} className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-foreground/[0.08] text-soft font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-foreground/[0.06] hover:border-foreground/[0.12] transition">
        <Settings className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> Edit Setup
      </button>
      {!practice && <button onClick={() => { window.location.href = `${import.meta.env.BASE_URL}tv/camera/${tournamentMatch?.id || match.id || ""}`; }} className="py-2.5 px-2 bg-danger/10 hover:bg-danger/20 text-danger font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-danger/20 hover:border-danger/40 transition cursor-pointer">
        <Camera className="w-3.5 h-3.5 shrink-0" /> Broadcast
      </button>}
    </>
  );
}

/** "More" tab: add set, let, fault, cards, retire, log, cancel and abort. */
export function MoreActions({
  match,
  tournamentMatch,
  forceEndSet,
  callLet,
  callServiceFault,
  setShowCardPanel,
  setCardTarget,
  setShowRetireModal,
  showLog,
  setShowLog,
  handleClose,
  setConfirmAction,
  practice = false,
}: Pick<
  UmpireScoringScreenProps,
  | "practice"
  | "match"
  | "tournamentMatch"
  | "forceEndSet"
  | "callLet"
  | "callServiceFault"
  | "setShowCardPanel"
  | "setCardTarget"
  | "setShowRetireModal"
  | "showLog"
  | "setShowLog"
  | "handleClose"
> & {
  setConfirmAction: React.Dispatch<React.SetStateAction<ConfirmActionState | null>>;
}) {
  return (
    <>
      <button
        onClick={forceEndSet}
        className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-[color-mix(in_srgb,var(--success)_10%,transparent)] border border-foreground/[0.06] hover:border-[color-mix(in_srgb,var(--success)_30%,transparent)] text-soft hover:text-success font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 transition"
      >
        <Plus className="w-3.5 h-3.5 shrink-0" /> Add Set
      </button>
      <button
        onClick={callLet}
        className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-info/10 border border-foreground/[0.06] hover:border-info/30 text-soft hover:text-info font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 transition"
      >
        ↩ Let
      </button>
      <button
        onClick={() => callServiceFault(match.serverTeam)}
        className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-secondary/10 border border-foreground/[0.06] hover:border-secondary/30 text-soft hover:text-secondary font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 transition"
      >
        ✗ Fault
      </button>
      <button
        onClick={() => { setShowCardPanel(true); setCardTarget(null); }}
        className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-warning/10 border border-foreground/[0.06] hover:border-warning/30 text-soft hover:text-warning font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 transition"
      >
        <Flag className="w-3.5 h-3.5 shrink-0" /> Cards
      </button>
      <button
        onClick={() => setShowRetireModal(true)}
        className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-danger/10 border border-foreground/[0.06] hover:border-danger/30 text-soft hover:text-danger font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 transition"
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Retire
      </button>
      <button
        onClick={() => setShowLog(!showLog)}
        className="py-2.5 px-2 bg-foreground/[0.04] hover:bg-foreground/[0.08] border border-foreground/[0.06] text-soft font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 transition"
      >
        <BookOpen className="w-3.5 h-3.5 shrink-0" /> Log ({match.pointLog.length})
      </button>
      <div className="col-span-2 sm:col-span-3 md:col-span-4 border-t border-foreground/[0.06] my-1" />
      <button
        onClick={() => setConfirmAction({
          title: "Cancel Match",
          message: "Are you sure you want to exit without saving? Any unsaved progress will be lost.",
          confirmLabel: "Cancel Match",
          confirmColor: "bg-danger hover:bg-danger/90",
          onConfirm: () => handleClose({ endBroadcast: true }),
        })}
        className="py-2.5 px-2 bg-foreground/[0.03] hover:bg-danger/10 text-danger font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-foreground/[0.05] hover:border-danger/20 transition"
      >
        <X className="w-3.5 h-3.5 shrink-0" /> Cancel
      </button>
      {/* Abort writes to the live board and the match row: never in practice. */}
      {!practice && <button
        onClick={() => setConfirmAction({
          title: "Abort Match",
          message: "Are you sure you want to permanently abort this match and delete its records?",
          confirmLabel: "Abort Match",
          confirmColor: "bg-danger hover:bg-danger/90",
          onConfirm: async () => {
            try {
              const lm = await umpireService.fetchLiveMatchesRegistry();
              if (lm[match.id]) {
                delete lm[match.id];
                await umpireService.saveLiveMatchesRegistry(lm);
              }
              if (!match.isFriendly) {
                const tId = tournamentMatch?.id || match.dbId || match.id;
                if (tId) {
                  await umpireService.resetMatchToScheduled(tId, "Umpire aborted the live scoring broadcast before completion");
                }
              }
            } catch (e) {
              console.error("Failed to abort broadcast", e);
            }
            handleClose({ endBroadcast: true });
          },
        })}
        className="py-2.5 px-2 bg-foreground/[0.03] hover:bg-danger/10 text-danger font-bold text-[10px] sm:text-xs rounded-xl flex justify-center items-center gap-1.5 border border-foreground/[0.05] hover:border-danger/20 transition"
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Abort
      </button>}
    </>
  );
}
