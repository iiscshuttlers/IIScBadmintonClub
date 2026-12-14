import React, { useState } from "react";
import { toast } from "sonner";
import {
  Trophy, Lock, Bell, CalendarDays, ArrowLeftRight, X, Play, SkipForward,
  Undo2, RotateCcw, Camera, Users, MapPin, Download, Upload, Loader2,
  AlertCircle, Check, Trash2, ChevronDown, ShieldCheck
} from "lucide-react";
import { MatchCorrectionDialog } from "@/components/admin/MatchCorrectionDialog";
import { MatchScoreDisplay } from "@/components/tournament/MatchScoreDisplay";
import { PlayerSelect } from "@/components/umpire/PlayerSelect";
import { downloadCSV, readCSVFile } from "@/utils/csvUtils";
import type { Tournament, TournamentMatch } from "@/types/tournament";
import {
  fetchTournamentParticipantsByCategory,
  adminUpdateTournamentMatch,
  deleteTournamentMatch,
  submitTournamentMatch,
  recordTournamentWalkover,
  undoTournamentMatch as undoTournamentMatchRpc,
  notifyTournamentMatch,
} from "@/services/tournamentService";
import { matchRules, type MatchRules } from "@/lib/badmintonScore";
import {
  bulkSchedulePatch,
  cleanCourt,
  csvRowsToBulkLines,
  parseBulkSchedule as parseBulkScheduleRows,
  roundListPriority,
  scheduleTemplateRows,
  statusAfterScheduleEdit,
  validateEditScore,
  type SetInput,
} from "./tournamentMatchesLogic";
import { friendlySlotLabel } from "@/lib/slotLabel";
import { MatchService } from "@/services/matchService";
import { formatDateTime, fromDateTimeInputValue, toDateTimeInputValue } from "@/lib/dates";

const COURT_PRESETS = ["C1", "C2", "C3"];

const cardCls = "bg-card rounded-2xl border border-border p-5 shadow-sm";
const inputCls = "w-full px-3 py-2.5 rounded-xl border border-border-strong bg-muted text-foreground text-sm outline-none focus:ring-2 focus:ring-primary transition";
const labelCls = "block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5";

const COURT_COLORS: Record<string, string> = {
  C1: "bg-info/40 text-info",
  C2: "bg-success/40 text-success",
  C3: "bg-individual/15 text-individual",
  C4: "bg-warning/40 text-warning",
  C5: "bg-danger/40 text-danger",
  C6: "bg-accent/15 text-accent",
};

export function getCourtColorClass(court: string) {
  return COURT_COLORS[court.toUpperCase()] ?? "bg-muted text-soft";
}

export function MatchStatusChip({ match }: { match: { status: string; scheduled_at?: string | null; court_number?: string | null } }) {
  if (match.status === "walkover") return <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-info/40 text-info whitespace-nowrap">W/O</span>;
  if (match.status === "completed") return <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-primary/40 text-primary whitespace-nowrap">COMPLETED</span>;
  if (match.status === "in_progress") return <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-warning/40 text-warning whitespace-nowrap">LIVE</span>;
  if (match.scheduled_at) return <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-info/40 text-info whitespace-nowrap">SCHEDULED</span>;
  return <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-muted text-muted-foreground whitespace-nowrap">PENDING</span>;
}

/** A bracket label short enough for a button. */
function shortSide(label: string | null | undefined, fallback: string): string {
  const name = friendlySlotLabel(label ?? fallback);
  return name.length > 18 ? name.slice(0, 17) + "…" : name;
}

export interface TournamentMatchesTabProps {
  tournament: Tournament;
  matches: TournamentMatch[];
  activeCategory: string;
  isMasterAdmin: boolean;
  /**
   * Admins and the tournament's organisers (everyone who can open the
   * Manager): undo, reset, umpire assignment. The server checks the same.
   */
  canManage?: boolean;
  allPlayers?: any[];
  load: () => Promise<void>;
  setMatches: React.Dispatch<React.SetStateAction<TournamentMatch[]>>;
  confirm: (opts: any) => Promise<boolean>;
  session: any;
  showBulkSchedule: boolean;
  setShowBulkSchedule: (show: boolean) => void;
}

export function TournamentMatchesTab({
  tournament,
  matches,
  activeCategory,
  isMasterAdmin,
  canManage = true,
  allPlayers,
  load,
  setMatches,
  confirm,
  session,
  showBulkSchedule,
  setShowBulkSchedule,
}: TournamentMatchesTabProps) {
  const [actingOn, setActingOn] = useState<string | null>(null);
  const [savingScore, setSavingScore] = useState(false);
  const [correcting, setCorrecting] = useState<{ id: string; t1: string; t2: string } | null>(null);
  // `side` is only the hand-picked winner for an incomplete score (retirement or
  // concession); when the games decide the match, their winner is used instead.
  const [editScore, setEditScore] = useState<{
    matchId: string; side: 1 | 2 | null; rules: MatchRules; setsData: SetInput[];
  } | null>(null);
  // `otherCourt`: the "Other" option is chosen and the court is typed by hand.
  const [editSchedule, setEditSchedule] = useState<{ matchId: string; court: string; at: string; otherCourt: boolean } | null>(null);
  const [assignUmpire, setAssignUmpire] = useState<{ matchId: string; umpireId: string } | null>(null);
  const [bulkText, setBulkText] = useState("");
  const [bulkPreview, setBulkPreview] = useState<{ matchCode: string; court: string; at: string; found: boolean; wrongCategory?: boolean }[]>([]);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [remindSendingId, setRemindSendingId] = useState<string | null>(null);
  const [remindSentMap, setRemindSentMap] = useState<Record<string, boolean>>({});
  const [swapParticipant, setSwapParticipant] = useState<{ matchId: string; side: 1 | 2 } | null>(null);
  const [catParticipants, setCatParticipants] = useState<{ id: string; player_id: string | null; partner_id: string | null; display_name: string | null; category: string }[]>([]);
  const [swapSaving, setSwapSaving] = useState(false);

  const loadParticipants = async (cat: string) => {
    try {
      const data = await fetchTournamentParticipantsByCategory(tournament.id, cat);
      setCatParticipants(data);
    } catch {
      setCatParticipants([]);
    }
  };

  const executeSwap = async (participantId: string) => {
    if (!swapParticipant) return;
    setSwapSaving(true);
    const p = catParticipants.find((x) => x.id === participantId);
    if (!p) { setSwapSaving(false); return; }
    const label = p.display_name ?? allPlayers?.find((x: any) => x.id === p.player_id)?.full_name ?? "Unknown";
    const payload: Partial<TournamentMatch> = {};
    if (swapParticipant.side === 1) {
      payload.player1_id = p.player_id;
      payload.player3_id = p.partner_id;
      payload.team1_label = label;
    } else {
      payload.player2_id = p.player_id;
      payload.player4_id = p.partner_id;
      payload.team2_label = label;
    }
    try {
      await adminUpdateTournamentMatch(swapParticipant.matchId, payload, "Replace a pre-start bracket participant");
      toast.success("Participant swapped");
      setSwapParticipant(null);
      await load();
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setSwapSaving(false);
    }
  };

  const setStatus = async (matchId: string, status: string) => {
    setActingOn(matchId);
    try {
      await adminUpdateTournamentMatch(matchId, { status }, `Set match status to ${status}`);
      setMatches((prev) => prev.map((m) => m.id === matchId ? { ...m, status } : m));
    } catch (e: any) {
      toast.error("Failed to update status: " + e.message);
    } finally {
      setActingOn(null);
    }
  };

  /** Names for the walkover prompts (bracket labels, "Side 1/2" when empty). */
  const sideNames = (matchId: string) => {
    const m = matches.find((x) => x.id === matchId);
    return {
      t1: friendlySlotLabel(m?.team1_label ?? "Side 1"),
      t2: friendlySlotLabel(m?.team2_label ?? "Side 2"),
    };
  };

  /** Undo straight from the toast: a mis-tapped walkover is one tap away from fixed. */
  const undoAction = (matchId: string) => ({
    label: "Undo",
    onClick: async () => {
      try {
        await undoTournamentMatchRpc(matchId);
        toast.success("Walkover undone");
        await load();
      } catch (err: any) {
        toast.error(err?.message ?? "Could not undo");
      }
    },
  });

  const submitWalkover = async (matchId: string, winningSide: 0 | 1 | 2) => {
    const { t1, t2 } = sideNames(matchId);
    const ok = await confirm({
      title: winningSide === 0 ? "Record a double walkover?" : "Record a walkover?",
      description: winningSide === 0
        ? `Neither ${t1} nor ${t2} turned up. Nobody advances and the next round gets a bye.`
        : `${winningSide === 1 ? t1 : t2} advances; ${winningSide === 1 ? t2 : t1} didn't show.`,
      confirmLabel: winningSide === 0 ? "Double walkover" : `Walkover to ${winningSide === 1 ? t1 : t2}`,
      confirmVariant: "danger",
    });
    if (!ok) return;
    setActingOn(matchId);
    try {
      await recordTournamentWalkover({
        p_match_id: matchId,
        p_winner_side: winningSide,
        p_umpire_id: null,
      });
      toast.success(winningSide === 0 ? "Double walkover recorded" : `Walkover: ${winningSide === 1 ? t1 : t2} advances`, {
        action: undoAction(matchId),
        duration: 10000,
      });
      await load();
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setActingOn(null);
    }
  };

  const assignBye = async (matchId: string, winningSide: 1 | 2) => {
    const { t1, t2 } = sideNames(matchId);
    const ok = await confirm({
      title: "Give a bye?",
      description: `${winningSide === 1 ? t1 : t2} goes through without playing.`,
      confirmLabel: `Bye to ${winningSide === 1 ? t1 : t2}`,
      confirmVariant: "primary",
    });
    if (!ok) return;
    setActingOn(matchId);
    try {
      await recordTournamentWalkover({
        p_match_id: matchId,
        p_winner_side: winningSide,
        p_umpire_id: null,
      });
      toast.success("BYE assigned", { action: undoAction(matchId), duration: 10000 });
      await load();
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setActingOn(null);
    }
  };

  const undoTournamentMatch = async (id: string) => {
    const ok = await confirm({
      title: "Undo this result?",
      description: "The score (or walkover) is cleared, the next-round slot goes back to \"Winner of …\", any ELO change is reversed and the match is scheduled again.",
      confirmLabel: "Undo Match",
      confirmVariant: "danger",
    });
    if (!ok) return;
    setActingOn(id);
    try {
      await undoTournamentMatchRpc(id);
      toast.success("Tournament match undone successfully");
      await load();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to undo match");
    } finally {
      setActingOn(null);
    }
  };

  const submitEditScore = async () => {
    if (!editScore) return;
    const checked = validateEditScore(editScore.setsData, editScore.rules);
    if (checked.ok === false) { toast.error(checked.error); return; }
    const { sets: setsArr, score: scoreStr } = checked;
    // Decided games always name the winner; a hand-picked side only counts for an
    // incomplete score (retirement or concession).
    const winnerSide = checked.winnerSide ?? editScore.side;
    if (!winnerSide) {
      toast.error("Score is incomplete. Choose the side that won by retirement or concession.");
      return;
    }
    if (savingScore) return;
    setSavingScore(true);
    try {
      await submitTournamentMatch({
        p_match_id: editScore.matchId,
        p_winner_side: winnerSide,
        p_score: scoreStr,
        p_sets: setsArr,
        p_umpire_id: null,
        p_expected_revision: matches.find((match) => match.id === editScore.matchId)?.result_revision ?? 0,
      });
      toast.success("Score saved");
      setEditScore(null);
      await load();
    } catch (error: any) {
      // Keep the editor open so the typed score isn't lost.
      toast.error(error.message);
    } finally {
      setSavingScore(false);
    }
  };

  const saveSchedule = async () => {
    if (!editSchedule) return;
    // The datetime-local value is IST wall time, whatever the device's zone.
    const isoAt = fromDateTimeInputValue(editSchedule.at);

    const match = matches.find((m) => m.id === editSchedule.matchId);
    const court = cleanCourt(editSchedule.court);

    const newStatus = statusAfterScheduleEdit(match?.status, isoAt, court);
    // Only a real move re-arms the reminder; saving the same slot again must
    // not remind players a second time.
    const sameTime = (match?.scheduled_at ? new Date(match.scheduled_at).getTime() : null) ===
      (isoAt ? new Date(isoAt).getTime() : null);
    const slotChanged = !sameTime || cleanCourt(match?.court_number ?? "") !== court;

    try {
      await adminUpdateTournamentMatch(editSchedule.matchId, {
        court_number: court || null,
        scheduled_at: isoAt,
        status: newStatus,
        ...(slotChanged ? { reminder_sent: false } : {}),
      }, "Edit the match court and scheduled time");
      await load();
      setEditSchedule(null);
      toast.success("Schedule saved");
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  const saveUmpire = async () => {
    if (!assignUmpire) return;
    setActingOn(assignUmpire.matchId);
    try {
      await adminUpdateTournamentMatch(assignUmpire.matchId, {
        umpired_by: assignUmpire.umpireId || null,
      }, assignUmpire.umpireId ? "Assign an umpire" : "Remove the umpire assignment");
      toast.success("Umpire updated");
      await load();
      setAssignUmpire(null);
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setActingOn(null);
    }
  };

  const downloadScheduleTemplate = () => {
    const header = ["MatchCode", "Court", "Date (YYYY-MM-DD)", "Time (HH:MM)"];
    const rows = scheduleTemplateRows(matches, activeCategory);
    downloadCSV(`${activeCategory}_schedule_template.csv`, [header, ...rows]);
  };

  const handleScheduleCSV = async (file: File) => {
    const rows = await readCSVFile(file);
    const lines = csvRowsToBulkLines(rows);
    setBulkText(lines.join("\n"));
    parseBulkSchedule(lines.join("\n"));
  };

  const parseBulkSchedule = (text: string) => {
    setBulkPreview(parseBulkScheduleRows(text, matches, activeCategory));
  };

  const saveBulkSchedule = async () => {
    setBulkSaving(true);
    let attempted = 0;
    let unchanged = 0;
    const failed: { code: string; message: string }[] = [];
    try {
      // Every row is tried, so one failure doesn't leave the rest unsaved.
      for (const row of bulkPreview) {
        if (!row.found || row.wrongCategory) continue;
        const match = matches.find((m) => m.match_code === row.matchCode);
        if (!match) continue;
        const patch = bulkSchedulePatch(match, row);
        if (!patch) { unchanged++; continue; }
        attempted++;
        try {
          await adminUpdateTournamentMatch(match.id, patch, "Bulk order-of-play schedule update");
        } catch (error: any) {
          failed.push({ code: row.matchCode, message: error?.message ?? "Could not save" });
        }
      }
      try {
        await load();
      } catch {
        /* intentional — the saves above stand; the list refreshes on the next load */
      }
    } finally {
      setBulkSaving(false);
    }

    const saved = attempted - failed.length;
    if (failed.length) {
      // Keep the dialog open: saving again retries only the rows that still differ.
      toast.error(
        `Saved ${saved} of ${attempted}; ${failed.length} failed: ${failed.map((f) => f.code).join(", ")}`,
        { description: failed[0].message },
      );
      return;
    }
    setShowBulkSchedule(false);
    setBulkText("");
    setBulkPreview([]);
    const noChange = unchanged ? `; ${unchanged} had no changes` : "";
    toast.success(`Bulk schedule saved for ${saved} match${saved !== 1 ? "es" : ""}${noChange}`);
  };

  const categoryMatches = matches.filter((m) => m.category === activeCategory);
  const rounds = [...new Set(categoryMatches.map((m) => m.round))].sort((a, b) => a - b);

  return (
    <div className="space-y-4">
      {correcting && (
        <MatchCorrectionDialog
          open
          onOpenChange={(o) => { if (!o) setCorrecting(null); }}
          matchId={correcting.id}
          team1Label={correcting.t1}
          team2Label={correcting.t2}
          onApplied={() => void load()}
        />
      )}
      {[...rounds].reverse().map((round) => {
        const roundMatches = categoryMatches
          .filter((m) => m.round === round)
          .sort((a, b) => roundListPriority(a.status) - roundListPriority(b.status));
        const roundName = roundMatches[0]?.round_name ?? `Round ${round}`;
        return (
          <details key={round} className="group mb-6">
            <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center gap-2 mb-3 select-none outline-none hover:bg-card/50 p-2 rounded-xl transition">
              <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform group-open:-rotate-180" />
              <h3 className="text-sm font-black uppercase tracking-widest text-muted-foreground">{roundName}</h3>
            </summary>
            <div className="space-y-2 pl-2">
              {roundMatches.map((m) => {
                const busy = actingOn === m.id;
                const isEditing = editScore?.matchId === m.id;
                const isScheduling = editSchedule?.matchId === m.id;
                const isByeMatch = m.team1_label === "BYE" || m.team2_label === "BYE";
                const canEdit = (!m.locked || isMasterAdmin) && !isByeMatch;

                return (
                  <div key={m.id} className={`${cardCls} !p-0 overflow-hidden`}>
                    <div className="flex items-center gap-2 flex-wrap px-4 py-2.5 bg-muted/30 border-b border-border">
                      <span className="text-[11px] font-black text-muted-foreground uppercase tracking-wider bg-muted-strong/60 px-2 py-0.5 rounded-md">{m.match_code}</span>
                      <MatchStatusChip match={m} />
                      {m.reminder_sent && (
                        <span className="flex items-center gap-0.5 text-[10px] font-bold text-success" title="Notification sent">
                          <Bell className="w-3 h-3 fill-current" /> Notified
                        </span>
                      )}
                      {m.locked && <Lock className="w-3.5 h-3.5 text-warning" aria-label="Locked" />}
                      {m.scored_by && m.status === 'completed' && (
                        <span className="text-[10px] font-bold text-muted-foreground flex items-center gap-1 ml-auto">
                          <Trophy className="w-3 h-3" /> {allPlayers?.find((p) => p.id === m.scored_by)?.full_name || "Umpire"}
                        </span>
                      )}
                    </div>

                    <div className="px-4 py-3">
                      {(m.court_number || m.scheduled_at) && (
                        <div className="flex items-center gap-2 flex-wrap mb-2.5">
                          {m.court_number && (
                            <span className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full ${getCourtColorClass(m.court_number)}`}>
                              Court {m.court_number}
                            </span>
                          )}
                          {m.scheduled_at && (
                            <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <CalendarDays className="w-3 h-3" />
                              {formatDateTime(m.scheduled_at, { weekday: "short", year: "auto" })}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <div className={`text-sm font-bold truncate ${m.winner_side === 1 ? "text-primary" : "text-soft"}`}>
                            {friendlySlotLabel(m.team1_label ?? "TBD")}
                            {m.status === "scheduled" && (!m.locked || isMasterAdmin) && m.team1_label && m.team1_label !== "TBD" && (
                              <button onClick={() => { setSwapParticipant({ matchId: m.id, side: 1 }); loadParticipants(m.category); }}
                                className="ml-1 inline-flex align-middle text-muted-foreground hover:text-info transition" title="Swap participant">
                                <ArrowLeftRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <span className="text-[10px] font-black text-muted-foreground uppercase shrink-0">vs</span>
                        <div className="flex-1 min-w-0 text-right">
                          <div className={`text-sm font-bold truncate ${m.winner_side === 2 ? "text-primary" : "text-soft"}`}>
                            {m.status === "scheduled" && (!m.locked || isMasterAdmin) && m.team2_label && m.team2_label !== "TBD" && (
                              <button onClick={() => { setSwapParticipant({ matchId: m.id, side: 2 }); loadParticipants(m.category); }}
                                className="mr-1 inline-flex align-middle text-muted-foreground hover:text-info transition" title="Swap participant">
                                <ArrowLeftRight className="w-3 h-3" />
                              </button>
                            )}
                            {friendlySlotLabel(m.team2_label ?? "TBD")}
                          </div>
                        </div>
                      </div>

                      {swapParticipant?.matchId === m.id && (
                        <div className="mt-2 p-2.5 rounded-lg bg-info/10 border border-info/40">
                          <div className="flex items-center gap-2 mb-1.5">
                            <ArrowLeftRight className="w-3.5 h-3.5 text-info" />
                            <span className="text-[11px] font-black text-info">
                              Swap {swapParticipant.side === 1 ? m.team1_label : m.team2_label}
                            </span>
                            <button onClick={() => setSwapParticipant(null)} className="ml-auto text-muted-foreground hover:text-foreground">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <select
                            className="w-full text-xs rounded-md border border-border-strong bg-card px-2 py-1.5"
                            defaultValue=""
                            disabled={swapSaving}
                            onChange={(e) => { if (e.target.value) executeSwap(e.target.value); }}
                          >
                            <option value="" disabled>Select participant...</option>
                            {catParticipants.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.display_name ?? "Unknown"}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {m.status === "completed" && (
                        <div className="mt-2">
                          <MatchScoreDisplay
                            sets_history={m.sets_history}
                            result_note={(m as { result_note?: string | null }).result_note}
                            team1_label={friendlySlotLabel(m.team1_label ?? "Team 1")}
                            team2_label={friendlySlotLabel(m.team2_label ?? "Team 2")}
                            winner_side={m.winner_side}
                            status={m.status}
                          />
                        </div>
                      )}
                    </div>

                    <div className="px-4 pb-3 pt-1 space-y-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {m.status === "scheduled" && canEdit && (
                          <button onClick={() => setStatus(m.id, "in_progress")} disabled={busy}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-warning/40 text-warning hover:bg-warning/40 transition">
                            <Play className="w-3 h-3" /> Start
                          </button>
                        )}
                        {m.status !== "completed" && canEdit && (
                          <>
                            <button onClick={() => {
                              const rules = matchRules(m);
                              setEditScore({ matchId: m.id, side: null, rules, setsData: Array.from({ length: rules.bestOfSets }, () => ({ t1: "", t2: "" })) });
                            }}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-primary/40 text-primary hover:bg-primary/50 transition">
                              <Trophy className="w-3 h-3" /> Score
                            </button>
                            <button onClick={() => submitWalkover(m.id, 1)} disabled={busy}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-border-strong text-muted-foreground hover:bg-muted transition">
                              <SkipForward className="w-3 h-3" /> W/O → {shortSide(m.team1_label, "Side 1")}
                            </button>
                            <button onClick={() => submitWalkover(m.id, 2)} disabled={busy}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-border-strong text-muted-foreground hover:bg-muted transition">
                              <SkipForward className="w-3 h-3" /> W/O → {shortSide(m.team2_label, "Side 2")}
                            </button>
                            <button onClick={() => submitWalkover(m.id, 0)} disabled={busy}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-danger/40 text-danger hover:bg-danger/20 transition">
                              <SkipForward className="w-3 h-3" /> Double W/O
                            </button>
                            <button onClick={() => assignBye(m.id, 1)} disabled={busy}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-info/25 text-info hover:bg-info/10 transition">
                              <SkipForward className="w-3 h-3" /> Bye → {shortSide(m.team1_label, "Side 1")}
                            </button>
                            <button onClick={() => assignBye(m.id, 2)} disabled={busy}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-info/25 text-info hover:bg-info/10 transition">
                              <SkipForward className="w-3 h-3" /> Bye → {shortSide(m.team2_label, "Side 2")}
                            </button>
                          </>
                        )}
                        {(m.status === "completed" || m.status === "walkover") && !isByeMatch && (
                          <button
                            onClick={() => setCorrecting({ id: m.id, t1: m.team1_label ?? "Side 1", t2: m.team2_label ?? "Side 2" })}
                            className="flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] text-[11px] font-bold rounded-lg border border-primary/50 text-primary hover:bg-primary/5 transition"
                            title="Preview and apply an audited result correction"
                          >
                            <ShieldCheck className="w-3 h-3" /> Correct
                          </button>
                        )}
                        {(m.status === "completed" || m.status === "walkover") && canManage && (
                          <>
                            <button onClick={() => undoTournamentMatch(m.id)} disabled={busy}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-danger text-danger hover:bg-danger/30 transition">
                              <Undo2 className="w-3 h-3" /> Undo Match
                            </button>
                          </>
                        )}

                        <div className="flex-1" />

                        {!isByeMatch && m.status === "scheduled" && (
                          <button
                            disabled={remindSendingId === m.id}
                            onClick={async () => {
                              setRemindSendingId(m.id);
                              try {
                                await notifyTournamentMatch(m.id, "manual");
                                toast.success("Reminder sent!");
                                setRemindSentMap((prev) => ({ ...prev, [m.id]: true }));
                                setTimeout(() => {
                                  setRemindSentMap((prev) => ({ ...prev, [m.id]: false }));
                                }, 3000);
                              } catch (e: any) {
                                toast.error(e.message ?? "Failed to send reminder");
                              } finally {
                                setRemindSendingId(null);
                              }
                            }}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-lg border border-border-strong text-muted-foreground hover:bg-muted transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
                          >
                            {remindSendingId === m.id ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin text-warning" />
                                <span>Sending...</span>
                              </>
                            ) : remindSentMap[m.id] ? (
                              <>
                                <Check className="w-3 h-3 text-success" />
                                <span className="text-success font-black">Sent!</span>
                              </>
                            ) : (
                              <>
                                <AlertCircle className="w-3 h-3 text-warning" />
                                <span>Remind</span>
                              </>
                            )}
                          </button>
                        )}
                        {!isByeMatch && (
                          <>
                            <button onClick={() => {
                              const localAt = toDateTimeInputValue(m.scheduled_at);
                              const court = cleanCourt(m.court_number);
                              setEditSchedule({ matchId: m.id, court, at: localAt, otherCourt: court !== "" && !COURT_PRESETS.includes(court) });
                            }}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-border-strong text-muted-foreground hover:bg-muted transition">
                              <CalendarDays className="w-3 h-3" /> Schedule
                            </button>
                            <button onClick={() => { window.location.href = `${import.meta.env.BASE_URL}tv/camera/${m.id}`; }}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-danger/50 text-danger hover:bg-danger/30 transition">
                              <Camera className="w-3 h-3" /> Camera
                            </button>
                          </>
                        )}
                      </div>

                      {canManage && !isByeMatch && (
                        <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-dashed border-border-strong/40">
                          {m.status !== "completed" && m.status !== "walkover" && (
                            <button onClick={() => setAssignUmpire({ matchId: m.id, umpireId: m.umpired_by ?? "" })}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-border-strong text-muted-foreground hover:bg-muted transition">
                              <Users className="w-3 h-3" /> Umpire
                            </button>
                          )}

                          {m.status !== "scheduled" && (
                            <button onClick={async () => {
                              const ok = await confirm({
                                title: "Reset Match",
                                description: "Reset this match to Scheduled? This wipes score and status.",
                                confirmLabel: "Reset",
                                confirmVariant: "danger",
                              });
                              if (!ok) return;
                              setActingOn(m.id);
                              try {
                                if (m.status === "completed" || m.status === "walkover") {
                                  await undoTournamentMatchRpc(m.id);
                                  toast.success("Match result undone through the audited bracket rollback");
                                } else {
                                  // A live match with no result: back to scheduled and off the live board.
                                  await adminUpdateTournamentMatch(m.id, { status: "scheduled" }, "Reset a live match that has no result");
                                  await MatchService.removeLiveMatch(m.id).catch(() => {});
                                  toast.success("Match reset to scheduled");
                                }
                                await load();
                              } catch (error: any) {
                                toast.error(error.message);
                              } finally {
                                setActingOn(null);
                              }
                            }}
                              disabled={busy}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-danger/30 text-danger hover:bg-danger/30 transition">
                              <RotateCcw className="w-3 h-3" /> Reset
                            </button>
                          )}
                          {m.match_code.includes("_3RD_") && (
                            <button onClick={async () => {
                              const ok = await confirm({
                                title: "Delete 3rd Place Match",
                                description: `Delete ${m.match_code}? This cannot be undone.`,
                                confirmLabel: "Delete",
                                confirmVariant: "danger",
                              });
                              if (!ok) return;
                              setActingOn(m.id);
                              try {
                                await deleteTournamentMatch(m.id);
                                toast.success("3rd place match deleted");
                                await load();
                              } catch (error: any) {
                                toast.error(error.message);
                              } finally {
                                setActingOn(null);
                              }
                            }}
                              disabled={busy}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-danger/30 text-danger hover:bg-danger/30 transition">
                              <Trash2 className="w-3 h-3" /> Delete 3rd Place
                            </button>
                          )}
                          <div className="flex-1" />
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-bold uppercase tracking-widest text-muted-foreground">Status</span>
                            <select
                              value={m.status}
                              onChange={async (e) => {
                                const newStatus = e.target.value;
                                if (newStatus === m.status) return;
                                const ok = await confirm({
                                  title: "Change Match Status",
                                  description: `Force change to ${newStatus.toUpperCase()}?`,
                                  confirmLabel: "Change Status",
                                  confirmVariant: "primary",
                                });
                                if (!ok) return;
                                setActingOn(m.id);
                                const prev = { status: m.status };
                                try {
                                  await adminUpdateTournamentMatch(m.id, { status: newStatus }, `Force status from ${m.status} to ${newStatus}`);
                                  toast.success("Status updated", {
                                    action: { label: "Undo", onClick: async () => {
                                      await adminUpdateTournamentMatch(m.id, prev, `Undo forced status change back to ${m.status}`);
                                      await load();
                                    }},
                                    duration: 5000
                                  });
                                  await load();
                                } catch (error: any) {
                                  toast.error(error.message);
                                } finally {
                                  setActingOn(null);
                                }
                              }}
                              disabled={busy}
                              className="bg-transparent border border-border-strong text-[11px] font-bold uppercase text-muted-foreground rounded-lg px-2 py-1 outline-none transition cursor-pointer"
                            >
                              <option value="scheduled">Scheduled</option>
                              <option value="in_progress">In Progress</option>
                            </select>
                          </div>
                        </div>
                      )}
                      {isByeMatch && m.status !== "completed" && canManage && (
                        <button onClick={async () => {
                          setActingOn(m.id);
                          const wSide = m.team1_label === "BYE" ? 2 : 1;
                          try {
                            await recordTournamentWalkover({ p_match_id: m.id, p_winner_side: wSide, p_umpire_id: null });
                            toast.success("BYE match restored");
                            await load();
                          } catch (error: any) {
                            toast.error(error.message);
                          } finally {
                            setActingOn(null);
                          }
                        }}
                          disabled={busy}
                          className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-primary/40 text-primary hover:bg-primary/25 transition">
                          <RotateCcw className="w-3 h-3" /> Restore BYE
                        </button>
                      )}
                    </div>

                    {isEditing && (function() {
                      const { rules, setsData: sd } = editScore!;
                      const checked = validateEditScore(sd, rules);
                      const decidedWinner = checked.ok ? checked.winnerSide : null;
                      const anyScoreTyped = sd.some((s) => s.t1 !== "" || s.t2 !== "");
                      const updateSet = (i: number, field: "t1" | "t2", val: string) => {
                        let numStr = val.replace(/\D/g, "");
                        if (numStr && parseInt(numStr, 10) > rules.cap) numStr = String(rules.cap);
                        setEditScore((p) => p && ({ ...p, setsData: p.setsData.map((s, idx) => idx === i ? { ...s, [field]: numStr } : s) }));
                      };
                      return (
                        <div className="mt-3 pt-3 border-t border-border space-y-3">
                          <div className="flex items-center justify-center gap-2 mb-1 text-[10px] font-black text-muted-foreground uppercase tracking-widest bg-muted/50 py-1.5 rounded-lg border border-border-strong/50">
                            <span title="Points required to win a set">Win at {rules.pointsToWin}</span>
                            <span className="opacity-30">•</span>
                            <span title="Best of X sets">Best of {rules.bestOfSets}</span>
                            <span className="opacity-30">•</span>
                            <span title="Maximum points possible (Golden Point)">GP {rules.cap}</span>
                          </div>
                          <div className="grid grid-cols-[3rem_1fr_1.5rem_1fr] gap-x-2 items-center">
                            <div />
                            <div className="text-center text-[10px] font-black uppercase tracking-wider text-muted-foreground px-1">
                              {(function() {
                                const l = m.team1_label ?? "Team 1";
                                if (!l.includes("&")) return <div className="break-words whitespace-normal leading-[1.1]">{l}</div>;
                                const parts = l.split("&");
                                return (
                                  <div className="flex flex-col items-center leading-[1.1]">
                                    <span className="break-words whitespace-normal w-full">{parts[0].trim()}</span>
                                    <span className="text-[8px] opacity-40 lowercase my-0.5">and</span>
                                    <span className="break-words whitespace-normal w-full">{parts[1].trim()}</span>
                                  </div>
                                );
                              })()}
                            </div>
                            <div />
                            <div className="text-center text-[10px] font-black uppercase tracking-wider text-muted-foreground px-1">
                              {(function() {
                                const l = m.team2_label ?? "Team 2";
                                if (!l.includes("&")) return <div className="break-words whitespace-normal leading-[1.1]">{l}</div>;
                                const parts = l.split("&");
                                return (
                                  <div className="flex flex-col items-center leading-[1.1]">
                                    <span className="break-words whitespace-normal w-full">{parts[0].trim()}</span>
                                    <span className="text-[8px] opacity-40 lowercase my-0.5">and</span>
                                    <span className="break-words whitespace-normal w-full">{parts[1].trim()}</span>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                          {sd.map((s, i) => {
                            const before = validateEditScore(sd.slice(0, i), rules);
                            const isAlreadyWon = before.ok && before.winnerSide !== null;
                            const prevFilled = i === 0 || (sd[i - 1].t1 !== "" && sd[i - 1].t2 !== "");
                            // A game that still holds numbers stays editable, so one left over
                            // after the match was decided can be cleared instead of blocking Save.
                            const isDisabled = (!prevFilled || isAlreadyWon) && s.t1 === "" && s.t2 === "";

                            const t1n = parseInt(s.t1), t2n = parseInt(s.t2);
                            const t1Won = !isNaN(t1n) && !isNaN(t2n) && t1n > t2n;
                            const t2Won = !isNaN(t1n) && !isNaN(t2n) && t2n > t1n;
                            return (
                              <div key={i} className={`grid grid-cols-[3rem_1fr_1.5rem_1fr] gap-x-2 items-center ${isDisabled ? "opacity-40 pointer-events-none grayscale" : ""}`}>
                                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">G{i + 1}</span>
                                <input
                                  type="text" inputMode="numeric" value={s.t1}
                                  onChange={(e) => updateSet(i, "t1", e.target.value)}
                                  disabled={isDisabled}
                                  placeholder="—"
                                  className={`text-center font-black text-base rounded-xl border-2 py-2 outline-none transition w-full
                                    ${t1Won ? "border-primary bg-primary/30 text-primary/70"
                                            : "border-border-strong bg-muted text-foreground"}
                                    focus:border-primary`}
                                />
                                <span className="text-center text-xs font-bold text-muted-foreground">–</span>
                                <input
                                  type="text" inputMode="numeric" value={s.t2}
                                  onChange={(e) => updateSet(i, "t2", e.target.value)}
                                  disabled={isDisabled}
                                  placeholder="—"
                                  className={`text-center font-black text-base rounded-xl border-2 py-2 outline-none transition w-full
                                    ${t2Won ? "border-primary bg-primary/30 text-primary/70"
                                            : "border-border-strong bg-muted text-foreground"}
                                    focus:border-primary`}
                                />
                              </div>
                            );
                          })}
                          <div className="flex items-center gap-2 pt-1">
                            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground shrink-0">Winner</span>
                            {decidedWinner ? (
                              <span className="flex items-center gap-1.5 text-xs font-black text-primary">
                                <Trophy className="w-3 h-3" />
                                {decidedWinner === 1 ? (m.team1_label ?? "Team 1") : (m.team2_label ?? "Team 2")}
                                <span className="text-muted-foreground font-normal">(auto-detected)</span>
                              </span>
                            ) : (
                              <select
                                aria-label="Winner"
                                value={editScore!.side ?? ""}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setEditScore((p) => p && ({ ...p, side: v === "1" ? 1 : v === "2" ? 2 : null }));
                                }}
                                className="text-sm px-3 py-1.5 rounded-xl border border-border-strong bg-muted outline-none focus:ring-1 focus:ring-primary">
                                <option value="" disabled>Choose winner…</option>
                                <option value="1">{friendlySlotLabel(m.team1_label ?? "Team 1")}</option>
                                <option value="2">{friendlySlotLabel(m.team2_label ?? "Team 2")}</option>
                              </select>
                            )}
                          </div>
                          {!decidedWinner && anyScoreTyped && (
                            <p className="text-[11px] text-muted-foreground">
                              Score is incomplete — pick the side that won by retirement or concession
                            </p>
                          )}
                          <div className="flex gap-2 pt-1">
                            <button onClick={submitEditScore} disabled={savingScore}
                              className="disabled:opacity-60 px-4 py-1.5 rounded-xl bg-primary hover:bg-primary text-primary-foreground text-xs font-black transition">
                              Save
                            </button>
                            <button onClick={() => setEditScore(null)} className="text-xs text-muted-foreground hover:text-muted-foreground transition">Cancel</button>
                          </div>
                        </div>
                      );
                    })()}

                    {isScheduling && (
                      <div className="mt-3 pt-3 border-t border-border space-y-2">
                        <div className="flex gap-2">
                          <div>
                            <label className={labelCls}><MapPin className="w-3 h-3 inline mr-1" />Court</label>
                            <select
                              aria-label="Court"
                              value={editSchedule!.otherCourt ? "other" : editSchedule!.court}
                              onChange={(e) => {
                                const v = e.target.value;
                                setEditSchedule((p) => p && (v === "other"
                                  ? { ...p, otherCourt: true, court: p.otherCourt ? p.court : "" }
                                  : { ...p, otherCourt: false, court: v }));
                              }}
                              className="w-28 px-3 py-2 rounded-xl border border-border-strong bg-muted text-sm outline-none"
                            >
                              <option value="">Select</option>
                              {COURT_PRESETS.map((c) => (
                                <option key={c} value={c}>Court {c.slice(1)} ({c})</option>
                              ))}
                              <option value="other">Other</option>
                            </select>
                            {editSchedule!.otherCourt && (
                              <input
                                value={editSchedule!.court}
                                onChange={(e) => setEditSchedule((p) => p && ({ ...p, court: e.target.value }))}
                                placeholder="Enter court"
                                className="mt-1 w-28 px-3 py-2 rounded-xl border border-border-strong bg-muted text-sm outline-none"
                              />
                            )}
                          </div>
                          <div className="flex-1">
                            <label className={labelCls}><CalendarDays className="w-3 h-3 inline mr-1" />Date & Time</label>
                            <input type="datetime-local" value={editSchedule!.at ?? ""}
                              onChange={(e) => setEditSchedule((p) => p && ({ ...p, at: e.target.value }))}
                              className={inputCls} />
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={saveSchedule} className="px-4 py-1.5 rounded-xl bg-info hover:bg-info/90 text-info-foreground text-xs font-black transition">Save</button>
                          <button onClick={() => setEditSchedule(null)} className="text-xs text-muted-foreground hover:text-muted-foreground transition">Cancel</button>
                        </div>
                      </div>
                    )}

                    {assignUmpire?.matchId === m.id && (
                      <div className="mt-3 pt-3 border-t border-border space-y-2">
                        <div>
                          <label className={labelCls}><Users className="w-3 h-3 inline mr-1" />Assign Umpire</label>
                          <div className="mt-1">
                            <PlayerSelect
                              value={assignUmpire.umpireId}
                              onChange={(v) => setAssignUmpire(p => p ? { ...p, umpireId: v } : null)}
                              players={allPlayers ?? []}
                              placeholder="Select an umpire..."
                            />
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={saveUmpire} className="px-4 py-1.5 rounded-xl bg-info hover:bg-info/90 text-info-foreground text-xs font-black transition">Save</button>
                          <button onClick={() => setAssignUmpire(null)} className="text-xs text-muted-foreground hover:text-muted-foreground transition">Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        );
      })}

      {showBulkSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-media/50 p-4">
          <div className="bg-card rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col gap-4 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-black text-foreground text-base">Bulk Schedule — {activeCategory}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">One match per line. Supported text formats:</p>
                <div className="mt-1 text-xs text-muted-foreground font-mono space-y-0.5">
                  <p>MS_QF_01: Court 3, 2026-06-30 10:00</p>
                  <p>MS_QF_02 court=4 date=2026-06-30 time=11:30</p>
                  <p>MS_SF_01, Court 1, 30/06/2026 14:00</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={downloadScheduleTemplate}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-border-strong text-xs font-black text-muted-foreground hover:text-info hover:border-info transition">
                  <Download className="w-3.5 h-3.5" /> CSV Template
                </button>
                <button onClick={() => setShowBulkSchedule(false)} className="text-muted-foreground hover:text-muted-foreground transition">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <textarea
              rows={7}
              placeholder={"MS_QF_01: Court 3, 2026-06-30 10:00\nMS_QF_02: Court 4, 2026-06-30 11:30\nMS_SF_01: Court 1, 2026-07-01 09:00"}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              className={`${inputCls} font-mono text-xs resize-none`}
            />

            <div className="flex items-center gap-3">
              <button
                onClick={() => parseBulkSchedule(bulkText)}
                className="px-4 py-2 rounded-xl bg-muted-strong hover:bg-faint text-foreground text-xs font-black transition">
                Preview
              </button>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs text-muted-foreground hover:text-info transition">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload CSV</span>
                <input type="file" accept=".csv" className="hidden"
                  onChange={async (e) => { const f = e.target.files?.[0]; if (f) await handleScheduleCSV(f); e.target.value = ""; }} />
              </label>
            </div>

            {bulkPreview.length > 0 && (
              <div className="border border-border-strong rounded-xl overflow-hidden text-xs">
                <div className="grid grid-cols-4 gap-0 bg-muted px-3 py-2 font-black text-muted-foreground uppercase tracking-wider text-[10px]">
                  <span>Match</span><span>Court</span><span>Date & Time</span><span>Status</span>
                </div>
                <div className="max-h-60 overflow-y-auto">
                  {bulkPreview.map((row, i) => (
                    <div key={i} className={`grid grid-cols-4 gap-0 px-3 py-2 border-t border-border ${!row.found ? "bg-danger/20" : ""}`}>
                      <span className="font-bold text-soft">{row.matchCode}</span>
                      <span className="text-muted-foreground">{row.court || <span className="text-soft">—</span>}</span>
                      <span className="text-muted-foreground">{row.at ? (formatDateTime(row.at, { year: "auto" }) || row.at) : <span className="text-soft">—</span>}</span>
                      <span className={row.found && !row.wrongCategory ? "text-primary font-bold" : "text-danger font-bold"}>
                        {!row.found ? "✗ Not found" : row.wrongCategory ? "⚠️ Wrong Category" : "✓ Found"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-3 pt-1">
              {(() => {
                const saveable = bulkPreview.filter((r) => r.found && !r.wrongCategory).length;
                return (
                  <button
                    onClick={saveBulkSchedule}
                    disabled={bulkSaving || saveable === 0}
                    className="px-5 py-2 rounded-xl bg-info hover:bg-info/90 text-info-foreground text-xs font-black transition disabled:opacity-40 disabled:cursor-not-allowed">
                    {bulkSaving ? "Saving…" : `Save ${saveable} Match${saveable !== 1 ? "es" : ""}`}
                  </button>
                );
              })()}
              <button onClick={() => { setShowBulkSchedule(false); setBulkText(""); setBulkPreview([]); }}
                className="text-xs text-muted-foreground hover:text-muted-foreground transition">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
