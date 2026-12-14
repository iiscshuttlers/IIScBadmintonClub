import { useState, useEffect, useCallback, useRef } from "react";
import {
  Loader2,
  Swords,
  ChevronLeft,
  Users,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useHistoryStep } from "@/hooks/useHistoryStep";
import { toast } from "sonner";
import { formatDateTime, fromDateTimeInputValue, toDateTimeInputValue } from "@/lib/dates";
import {
  submitTournamentMatch,
  adminUpdateTournamentMatch,
  recordTournamentWalkover as recordTournamentWalkoverService,
  notifyTournamentMatch,
  deleteTournamentMatch,
  fetchRoundRulesForTournaments,
  fetchUmpireDoneMatches,
  fetchUmpireOpenMatches,
  fetchUmpirePickerTournaments,
  subscribeToUmpireTournamentMatches,
} from "@/services/tournamentService";
import { teamService } from "@/services/teamService";
import { useTournamentReadiness } from "@/hooks/queries/useCheckins";
import { ReadySections } from "@/components/checkin/OfficialBoard";
import {
  UMPIRE_ROOT,
  compareUmpireQueue,
  enrichUmpireMatches,
  filterUpcomingMatches,
  parentNav,
  queueCourts,
  resolveUmpireStep,
  upcomingStatusCounts,
  validateDirectScore,
  type UmpireNav,
  type UpcomingFilters,
} from "./umpireTournamentLogic";
import { matchRules } from "@/lib/badmintonScore";
import { courtKey } from "@/lib/matchView";
import { friendlySlotLabel } from "@/lib/slotLabel";
import type { TournamentMatchForUmpire } from "./tournament-tab/types";
import { CAT_COLORS, DEFAULT_COLORS } from "./tournament-tab/constants";
import { FormatPicker, PendingTiesPanel, TournamentPicker, UpcomingFilterBar, UpcomingMatchList } from "./tournament-tab/FormatStep";
import { MatchSelectionStep } from "./tournament-tab/MatchSelectionStep";

const COURT_FILTER_KEY = "umpire_court_filter";
import { MatchDetailsCard } from "./tournament-tab/MatchDetailsCard";
import { DirectScoreModal, RescheduleModal, TieConsoleModal, WalkoverModal } from "./tournament-tab/ConfirmStepModals";
export type { TournamentMatchForUmpire } from "./tournament-tab/types";

interface Props {
  onStartMatch: (match: TournamentMatchForUmpire) => void;
  tournamentId?: string;
  tournament?: any;
  /**
   * Officials without a club umpire/admin role only see the tournaments they
   * officiate (the server refuses their writes anywhere else). Null: no limit.
   */
  allowedTournamentIds?: string[] | null;
  /**
   * Start the list on this court (the official's running rota slot). Applied
   * once per `id` (remembered for the session, so it doesn't fight a filter
   * the umpire changed); a new id applies it again. `showList` also returns
   * to the match list.
   */
  presetCourt?: { id: string; tournamentId: string | null; court: string; showList?: boolean } | null;
}

const PRESET_APPLIED_KEY = "umpire_court_preset_applied";

export function UmpireTournamentTab({ onStartMatch, tournamentId, tournament, allowedTournamentIds = null, presetCourt = null }: Props) {
  const [allMatches, setAllMatches] = useState<TournamentMatchForUmpire[]>([]);
  const [loading, setLoading] = useState(true);
  // Format → category → match is a drill-down with history entries, so Back
  // (on screen, phone or browser) climbs one level instead of leaving the page.
  const { value: nav, go: goTo, back: stepBack } = useHistoryStep<UmpireNav>("umpireStep", UMPIRE_ROOT, parentNav);
  const lastSelectedRef = useRef<TournamentMatchForUmpire | null>(null);

  // Filters for upcoming scheduled matches
  const [upcomingSearch, setUpcomingSearch] = useState("");
  const [upcomingFormat, setUpcomingFormat] = useState("ALL");
  const [upcomingDate, setUpcomingDate] = useState("ALL");
  // An umpire usually stays on one court all day, so the court filter is
  // remembered on this device (per tournament).
  const [upcomingCourt, setUpcomingCourtState] = useState<string>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COURT_FILTER_KEY) || "null") as { tid?: string; court?: string } | null;
      const tid = tournamentId ?? localStorage.getItem("umpire_selected_tournament");
      return saved && saved.tid === tid && saved.court ? saved.court : "ALL";
    } catch { return "ALL"; }
  });
  const [upcomingStatus, setUpcomingStatus] = useState<"ALL" | "upcoming" | "live" | "completed">("ALL");
  const [collapsedRounds, setCollapsedRounds] = useState<Record<string, boolean>>({});
  const [notifyingId, setNotifyingId] = useState<string | null>(null);
  const [walkoverFor, setWalkoverFor] = useState<TournamentMatchForUmpire | null>(null);
  const [savingWalkover, setSavingWalkover] = useState(false);
  const [rescheduleFor, setRescheduleFor] = useState<TournamentMatchForUmpire | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState("");
  const [rescheduleCourt, setRescheduleCourt] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [savingReschedule, setSavingReschedule] = useState(false);
  const [activeTieForConsole, setActiveTieForConsole] = useState<{ tie: any; tournament: any } | null>(null);
  const [pendingTies, setPendingTies] = useState<any[]>([]);
  const [availableTournaments, setAvailableTournaments] = useState<{ id: string; name: string }[]>([]);
  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(() => {
    if (tournamentId) return tournamentId;
    try { return localStorage.getItem("umpire_selected_tournament") || null; } catch { return null; }
  });
  const [showTournamentPicker, setShowTournamentPicker] = useState(false);

  const setUpcomingCourt: React.Dispatch<React.SetStateAction<string>> = (next) => {
    setUpcomingCourtState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      try {
        localStorage.setItem(COURT_FILTER_KEY, JSON.stringify({ tid: selectedTournamentId ?? tournamentId ?? null, court: value }));
      } catch { /* intentional: localStorage unavailable */ }
      return value;
    });
  };

  const switchTournament = (id: string) => {
    setSelectedTournamentId(id);
    setUpcomingCourtState("ALL");
    setShowTournamentPicker(false);
    try { localStorage.setItem("umpire_selected_tournament", id); } catch { /* intentional — localStorage unavailable in private mode or quota exceeded */ }
  };

  // Rota preset: the official's running slot puts the list on its court
  // (switching to its tournament when this list can show it).
  useEffect(() => {
    if (!presetCourt) return;
    const key = courtKey(presetCourt.court);
    const tid = presetCourt.tournamentId;
    if (!key) return;
    if (tournamentId && tid && tid !== tournamentId) return;
    if (!tournamentId && tid && allowedTournamentIds && !allowedTournamentIds.includes(tid)) return;
    try {
      if (sessionStorage.getItem(PRESET_APPLIED_KEY) === presetCourt.id) return;
      sessionStorage.setItem(PRESET_APPLIED_KEY, presetCourt.id);
    } catch { /* intentional: sessionStorage unavailable, apply once per mount */ }
    const targetTid = tournamentId ?? tid ?? selectedTournamentId;
    if (!tournamentId && tid && tid !== selectedTournamentId) {
      setSelectedTournamentId(tid);
      try { localStorage.setItem("umpire_selected_tournament", tid); } catch { /* intentional: localStorage unavailable */ }
    }
    setUpcomingCourtState(key);
    try {
      localStorage.setItem(COURT_FILTER_KEY, JSON.stringify({ tid: targetTid ?? null, court: key }));
    } catch { /* intentional: localStorage unavailable */ }
    if (presetCourt.showList && nav.step !== "format") goTo(UMPIRE_ROOT, { replace: true });
    // Once per preset id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetCourt?.id]);

  const [directScoreFor, setDirectScoreFor] = useState<TournamentMatchForUmpire | null>(null);
  const [directSets, setDirectSets] = useState<{ t1: string; t2: string }[]>([{ t1: "", t2: "" }, { t1: "", t2: "" }]);
  const [savingDirectScore, setSavingDirectScore] = useState(false);

  const { session, profile } = useAuth();
  const isAdmin = profile?.role === 'master_admin' || profile?.role === 'admin';
  const [deletingMatchId, setDeletingMatchId] = useState<string | null>(null);

  // Player check-in (Ready to play, Who's here, walkover record). Same data
  // for every official surface: hooks/queries/useCheckins.
  const checkinTid = selectedTournamentId ?? tournamentId ?? null;
  const readiness = useTournamentReadiness(checkinTid);
  const readinessMatch = (id: string | undefined) => (id ? readiness.matches.find((m) => m.id === id) ?? null : null);

  const openDirectScore = (m: TournamentMatchForUmpire) => {
    const numSets = m.best_of_sets || 3;
    const initial = Array.from({ length: numSets }, () => ({ t1: "", t2: "" }));
    setDirectSets(initial);
    setDirectScoreFor(m);
  };

  const submitDirectScore = async () => {
    if (!directScoreFor || !session?.user?.id) return;

    // Rules after enrichUmpireMatches: the round's rule, else the match's own columns.
    const checked = validateDirectScore(directSets, matchRules(directScoreFor));
    if (checked.ok === false) {
      toast.error(checked.error);
      return;
    }
    const { winnerSide, sets: setsArr, score: scoreStr } = checked;

    setSavingDirectScore(true);
    try {
      await submitTournamentMatch({
        p_match_id: directScoreFor.id,
        p_winner_side: winnerSide,
        p_score: scoreStr,
        p_sets: setsArr,
        p_umpire_id: session.user.id,
        p_expected_revision: directScoreFor.result_revision ?? 0,
      });

      toast.success("Score submitted", {
        description: `${friendlySlotLabel(directScoreFor.team1_label ?? "Team 1")} vs ${friendlySlotLabel(directScoreFor.team2_label ?? "Team 2")}: ${scoreStr}`,
      });
      setDirectScoreFor(null);
      goTo(UMPIRE_ROOT, { replace: true });
      load({ silent: true });
    } catch (e: any) {
      toast.error(e?.message || "Failed to submit score");
    } finally {
      setSavingDirectScore(false);
    }
  };

  const openReschedule = (m: TournamentMatchForUmpire) => {
    setRescheduleAt(toDateTimeInputValue(m.scheduled_at));
    setRescheduleCourt(m.court_number ?? "");
    setRescheduleReason("");
    setRescheduleFor(m);
  };

  /**
   * Move a match to a new slot. Court and time travel together because in
   * practice they change together — a match slips because its court is still
   * busy. Unlike the walkover this is a plain row update: nothing about the
   * bracket changes, and RLS already lets umpires write these columns.
   */
  const saveReschedule = async () => {
    if (!rescheduleFor) return;
    const iso = fromDateTimeInputValue(rescheduleAt);
    if (!iso) {
      toast.error("Pick a date and time for the match");
      return;
    }
    if (!rescheduleReason.trim()) {
      toast.error("Add a reason for the schedule change");
      return;
    }
    setSavingReschedule(true);
    try {
      await adminUpdateTournamentMatch(rescheduleFor.id, {
        scheduled_at: iso,
        court_number: rescheduleCourt.trim() || null,
        status: "scheduled",
        reminder_sent: false,
      }, rescheduleReason.trim());

      toast.success("Match rescheduled", {
        description: `${formatDateTime(iso, { year: "auto" })}` +
          `${rescheduleCourt.trim() ? ` · Court ${rescheduleCourt.trim()}` : ""} — players will be reminded again.`,
      });
      setRescheduleFor(null);
      load({ silent: true });
    } catch (e: any) {
      toast.error(e?.message || "Failed to reschedule match");
    } finally {
      setSavingReschedule(false);
    }
  };

  /**
   * Record a no-show. side 1|2 = that team advances; 0 = double walkover, where
   * nobody advances and the next-round slot becomes a BYE.
   */
  const recordWalkover = async (m: TournamentMatchForUmpire, winnerSide: 0 | 1 | 2) => {
    setSavingWalkover(true);
    try {
      await recordTournamentWalkoverService({
        p_match_id: m.id,
        p_winner_side: winnerSide,
      });
      toast.success(
        winnerSide === 0
          ? "Double walkover recorded — next round gets a bye"
          : `Walkover recorded — ${(winnerSide === 1 ? m.team1_label : m.team2_label) ?? "winner"} advances`,
      );
      setWalkoverFor(null);
      goTo(UMPIRE_ROOT, { replace: true });
      load({ silent: true });
    } catch (e: any) {
      toast.error(e?.message || "Failed to record walkover");
    } finally {
      setSavingWalkover(false);
    }
  };

  const handleNotify = async (e: React.MouseEvent, matchId: string) => {
    e.stopPropagation();
    try {
      setNotifyingId(matchId);
      await notifyTournamentMatch(matchId, "manual");
      toast.success("Notification Sent", {
        description: "Players have been notified via email and push.",
      });
    } catch (error: any) {
      toast.error("Error", {
        description: error.message || "Failed to send notification",
      });
    } finally {
      setNotifyingId(null);
    }
  };

  const deleteThirdPlaceMatch = async (m: TournamentMatchForUmpire) => {
    if (!confirm(`Remove 3rd place match ${m.match_code}? This cannot be undone.`)) return;
    setDeletingMatchId(m.id);
    try {
      await deleteTournamentMatch(m.id);
      setAllMatches(prev => prev.filter(x => x.id !== m.id));
      toast.success("3rd place match removed");
    } catch (err: any) {
      toast.error(err.message || "Failed to delete match");
    } finally {
      setDeletingMatchId(null);
    }
  };

  // `silent` is used by the realtime/focus refresh so the list updates in place
  // without flashing the spinner or surfacing a toast for a transient blip.
  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true);
    // Fetch all active tournaments for the picker
    const pickerTournaments = await fetchUmpirePickerTournaments(tournamentId);
    const allTournaments = allowedTournamentIds
      ? (pickerTournaments ?? []).filter((t) => allowedTournamentIds.includes(t.id))
      : pickerTournaments;

    if (!allTournaments?.length) { setLoading(false); return; }

    setAvailableTournaments(allTournaments);

    // Auto-select first tournament if none selected
    const activeTId = selectedTournamentId && allTournaments.some(t => t.id === selectedTournamentId)
      ? selectedTournamentId
      : allTournaments[0].id;
    if (!selectedTournamentId) {
      setSelectedTournamentId(activeTId);
      try { localStorage.setItem("umpire_selected_tournament", activeTId); } catch { /* intentional — localStorage unavailable in private mode or quota exceeded */ }
    }

    const tournamentIds = [activeTId];

    const [{ data: activeMatchData, error }, { data: doneMatchData }] = await Promise.all([
      fetchUmpireOpenMatches(tournamentIds),
      fetchUmpireDoneMatches(tournamentIds),
    ]);
    const matchData = [...(activeMatchData ?? []), ...(doneMatchData ?? [])];

    if (error) { if (!silent) toast.error(error.message); setLoading(false); return; }

    const rules = await fetchRoundRulesForTournaments(tournamentIds);

    const enriched: TournamentMatchForUmpire[] = enrichUmpireMatches(matchData ?? [], allTournaments, rules);

    enriched.sort(compareUmpireQueue);

    setAllMatches(enriched);

    // Fetch team ties needing official attention (unrevealed or pending lineups)
    try {
      const tiesData = await teamService.getUmpirePendingTies(tournamentIds);

      setPendingTies(tiesData || []);
    } catch (tieErr) {
      console.warn("Could not load pending ties for umpire tab", tieErr);
    }

    setLoading(false);
  }, [tournamentId, selectedTournamentId, allowedTournamentIds?.join(",")]);

  useEffect(() => { load(); }, [load]);

  // The match list used to be fetched exactly once on mount, so a bracket edit
  // (participant renamed, partner added late, Sync Names run) never reached an
  // umpire with the panel already open — they had to restart the app. Refresh
  // on realtime bracket changes and whenever the tab regains focus.
  //
  // This only refreshes the *selection* list. `selectedMatch` follows the
  // refreshed row (keeping the last one if it drops out), and an in-progress
  // scoring session lives in UmpireEngine, so neither is disturbed.
  useEffect(() => {
    const unsubscribe = subscribeToUmpireTournamentMatches(() => { load({ silent: true }); });

    const onFocus = () => {
      if (document.visibilityState === "visible") load({ silent: true });
    };
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);

    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const selectedCategory = nav.category;
  const foundMatch = nav.matchId
    ? allMatches.find((m) => m.id === nav.matchId) ?? (lastSelectedRef.current?.id === nav.matchId ? lastSelectedRef.current : null)
    : null;
  if (foundMatch) lastSelectedRef.current = foundMatch;
  const selectedMatch = foundMatch;
  // A step restored from history whose match is gone shows its parent view.
  const step: UmpireNav["step"] = resolveUmpireStep(nav, !!selectedMatch);

  const categories = [...new Set(allMatches.map((m) => m.category))];
  const matchesForCategory = allMatches.filter((m) => m.category === selectedCategory);

  if (loading) return (
    <div className="flex justify-center py-16">
      <Loader2 className="w-7 h-7 animate-spin text-primary" />
    </div>
  );

  if (!allMatches.length) return (
    <div className="flex items-center justify-center gap-3 py-6 px-4 rounded-xl bg-background/40 border border-border/60 text-center sm:text-left">
      <Swords className="w-5 h-5 text-muted-foreground shrink-0" />
      <div>
        <p className="text-xs font-bold text-soft">No tournament matches need umpiring right now.</p>
        <p className="text-[11px] text-muted-foreground">Matches appear here when scheduled or in-progress matches exist in the active tournament.</p>
      </div>
    </div>
  );

  // ── Step 1: Format selection ─────────────────────────────────────────────────
  if (step === "format") {
    const availableCourts = queueCourts(allMatches);

    const listFilters: UpcomingFilters = {
      status: upcomingStatus,
      search: upcomingSearch,
      format: upcomingFormat,
      court: upcomingCourt,
    };
    const upcomingScheduled = filterUpcomingMatches(allMatches, listFilters, session?.user?.id);
    // Pill numbers come from the same filter as the list, so they always agree.
    const statusCounts = upcomingStatusCounts(allMatches, listFilters);

    const currentTournament = availableTournaments.find(t => t.id === selectedTournamentId) ?? availableTournaments[0];

    return (
      <div className="space-y-4">
        {/* Tournament selector */}
        {currentTournament && (
          <TournamentPicker
            currentTournament={currentTournament}
            availableTournaments={availableTournaments}
            showTournamentPicker={showTournamentPicker}
            setShowTournamentPicker={setShowTournamentPicker}
            switchTournament={switchTournament}
            selectedTournamentId={selectedTournamentId}
          />
        )}

        {/* Check-in: courts, Ready to play, Waiting for players, Resting.
            Nothing here starts a match or records a walkover by itself. */}
        {checkinTid && <ReadySections data={readiness} tournamentId={checkinTid} />}

        {/* Team Ties Requiring Attention */}
        {pendingTies.length > 0 && (
          <PendingTiesPanel pendingTies={pendingTies} setActiveTieForConsole={setActiveTieForConsole} />
        )}

        {allMatches.length > 0 && (
          <div className="mb-6 space-y-3">
            <UpcomingFilterBar
              upcomingSearch={upcomingSearch}
              setUpcomingSearch={setUpcomingSearch}
              statusCounts={statusCounts}
              upcomingStatus={upcomingStatus}
              setUpcomingStatus={setUpcomingStatus}
              categories={categories}
              upcomingFormat={upcomingFormat}
              setUpcomingFormat={setUpcomingFormat}
              availableCourts={availableCourts}
              upcomingCourt={upcomingCourt}
              setUpcomingCourt={setUpcomingCourt}
            />

            <UpcomingMatchList
              upcomingScheduled={upcomingScheduled}
              lastSelectedRef={lastSelectedRef}
              goTo={goTo}
              nav={nav}
              handleNotify={handleNotify}
              notifyingId={notifyingId}
              myUserId={session?.user?.id}
            />
          </div>
        )}

        <FormatPicker categories={categories} allMatches={allMatches} goTo={goTo} />
      </div>
    );
  }

  // ── Step 2: Match selection ──────────────────────────────────────────────────
  if (step === "match" && selectedCategory) {
    return (
      <MatchSelectionStep
        selectedCategory={selectedCategory}
        matchesForCategory={matchesForCategory}
        stepBack={stepBack}
        collapsedRounds={collapsedRounds}
        setCollapsedRounds={setCollapsedRounds}
        isAdmin={isAdmin}
        setAllMatches={setAllMatches}
        deleteThirdPlaceMatch={deleteThirdPlaceMatch}
        deletingMatchId={deletingMatchId}
        lastSelectedRef={lastSelectedRef}
        goTo={goTo}
        nav={nav}
      />
    );
  }

  // ── Step 3: Confirm & start ──────────────────────────────────────────────────
  if (step === "confirm" && selectedMatch) {
    const colors = CAT_COLORS[selectedMatch.category] ?? DEFAULT_COLORS;

    return (
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <button
            onClick={() => stepBack()}
            className="p-1.5 rounded-lg bg-muted border border-border-strong hover:border-border-strong/90 transition text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-muted-foreground text-xs">Match Details</span>
        </div>

        <MatchDetailsCard
          colors={colors}
          selectedMatch={selectedMatch}
          checkinTid={checkinTid}
          readiness={readiness}
          readinessMatch={readinessMatch}
          onStartMatch={onStartMatch}
          setActiveTieForConsole={setActiveTieForConsole}
          setWalkoverFor={setWalkoverFor}
          openDirectScore={openDirectScore}
          openReschedule={openReschedule}
        />

        {rescheduleFor && (
          <RescheduleModal
            rescheduleFor={rescheduleFor}
            rescheduleAt={rescheduleAt}
            setRescheduleAt={setRescheduleAt}
            rescheduleCourt={rescheduleCourt}
            setRescheduleCourt={setRescheduleCourt}
            rescheduleReason={rescheduleReason}
            setRescheduleReason={setRescheduleReason}
            allMatches={allMatches}
            savingReschedule={savingReschedule}
            saveReschedule={saveReschedule}
            setRescheduleFor={setRescheduleFor}
          />
        )}

        {walkoverFor && (
          <WalkoverModal
            walkoverFor={walkoverFor}
            readiness={readiness}
            readinessMatch={readinessMatch}
            savingWalkover={savingWalkover}
            recordWalkover={recordWalkover}
            setWalkoverFor={setWalkoverFor}
          />
        )}

        {directScoreFor && (
          <DirectScoreModal
            directScoreFor={directScoreFor}
            directSets={directSets}
            setDirectSets={setDirectSets}
            savingDirectScore={savingDirectScore}
            submitDirectScore={submitDirectScore}
            setDirectScoreFor={setDirectScoreFor}
          />
        )}

        {/* Team Tie Lineup & Reveal Console Modal */}
        {activeTieForConsole && (
          <TieConsoleModal activeTieForConsole={activeTieForConsole} setActiveTieForConsole={setActiveTieForConsole} />
        )}
      </div>
    );
  }

  return null;
}
