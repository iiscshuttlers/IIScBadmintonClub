import type { BwfMatchState, CardType, CardTarget, ScoreConflictState } from "@/types/umpire";
import type { TournamentMatchForUmpire } from "../tournament-tab/types";

export interface UmpireScoringScreenProps {
  match: BwfMatchState;
  cards: Record<CardTarget, CardType[]>;
  updateMatch: (patch: Partial<BwfMatchState>) => void;
  addPoint: (team: 1 | 2) => void;
  deductPoint: (team: 1 | 2) => void;
  forceEndSet: () => void;
  reopenSet: (idx: number) => void;
  deleteSet: (idx: number) => void;
  handleEditSet: (idx: number, s1: string, s2: string) => void;
  callLet: () => void;
  callServiceFault: (team: 1 | 2) => void;
  issueCard: (target: CardTarget, cardType: CardType) => void;
  retireTeam: (team: 1 | 2) => void;
  saveMatchToProfile: () => Promise<any>;
  handleClose: (opts?: { endBroadcast?: boolean }) => void;
  startBreak: (secs: number, label: string) => void;
  endBreak: () => void;
  isSaving: boolean;
  hasSaved: boolean;
  isSyncing?: boolean;
  tournamentMatch?: TournamentMatchForUmpire | null;
  offlineSync: {
    isOffline: boolean;
    queuedCount: number;
    syncStatus: "idle" | "saved-locally" | "syncing" | "confirmed" | "error";
  };
  showChangeEnds: boolean;
  changeEndsReason: string;
  changeEndsTitle: string;
  confirmChangeEnds: () => void;
  showCardPanel: boolean;
  setShowCardPanel: (show: boolean) => void;
  cardTarget: CardTarget | null;
  setCardTarget: (target: CardTarget | null) => void;
  showRetireModal: boolean;
  setShowRetireModal: (show: boolean) => void;
  isDirectScoreOpen: boolean;
  setIsDirectScoreOpen: (open: boolean) => void;
  directWinner: 1 | 2 | null;
  setDirectWinner: (w: 1 | 2 | null) => void;
  directSetsText: string;
  setDirectSetsText: (text: string) => void;
  showLog: boolean;
  setShowLog: (show: boolean) => void;
  breakSecondsLeft: number | null;
  breakTotalSeconds: number | null;
  breakLabel: string;
  currentGameNum: number;
  setIsEditSetupOpen: (open: boolean) => void;
  conflictState?: ScoreConflictState | null;
  isResolvingConflict?: boolean;
  canCorrectMatch?: boolean;
  onKeepServerResult?: () => Promise<void> | void;
  onApplyCorrection?: (reason: string) => Promise<void> | void;
  onCloseConflictModal?: () => void;
  /** Undo the last rally, whichever side won it (score and serve restored). */
  undoLastRally?: () => void;
  /** Someone else holds the scorer lock: this screen is read-only. */
  scorerLock?: { name: string } | null;
  handoverRequested?: boolean;
  requestHandover?: () => void;
  takeOverNow?: () => void;
  approveHandover?: () => void;
  rejectHandover?: () => void;
  /** Umpire practice: buttons that talk to the server themselves are hidden. */
  practice?: boolean;
}

/** A pending "are you sure?" prompt shown through ConfirmActionModal. */
export type ConfirmActionState = {
  title: string;
  message: string;
  onConfirm: () => void;
  confirmLabel?: string;
  confirmColor?: string;
};
