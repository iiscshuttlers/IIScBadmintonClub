import { useState, useEffect, useRef } from "react";
import { useHistoryStep } from "@/hooks/useHistoryStep";
import { useLiveSiteData } from "@/hooks/useMatches";
import { isByeLabel } from "@/lib/umpire/umpireStateLogic";
import { 
  fetchActiveTournamentId, 
  getLiveMatchesFromSiteData, 
  fetchRecentCompletedMatches, 
  subscribeToLiveMatches 
} from "@/services/matchService";
import { teamService } from "@/services/teamService";
import { useAuth } from "@/contexts/AuthContext";
import { UmpireEngine } from "./UmpireEngine";
import { BwfMatchState, MatchEditState } from "@/types/umpire";
import { Play, Tv2, AlertTriangle, Swords, Lock, CalendarX, ChevronDown, ChevronUp, Clock, Hash, Search, Filter, CheckCircle2, User, Trophy } from "lucide-react";
import { useUmpireStore } from "@/store/umpireStore";
import { fetchSiteData } from "@/lib/siteData";
import { BeautifulScoreDisplay } from "@/components/feed/BeautifulScoreDisplay";
import { UmpireTournamentTab, type TournamentMatchForUmpire } from "./UmpireTournamentTab";
import { toast } from "sonner";
import { loadResumeState, type ResumableRow } from "@/lib/umpire/resumeMatch";
import { useMyOfficialTournamentIds } from "@/hooks/queries/useMyOfficialTournaments";
import { fetchActiveTournamentIdAmong } from "@/services/tournament/tournaments";
import { RecentMatchCard, type RecentMatchData } from "./RecentMatchCard";
import { GraduationCap } from "lucide-react";
import { MyRotaSlotsCard } from "@/components/officials/MyRotaSlotsCard";
import { useMyRotaSlots, useNow } from "@/components/officials/useMyRotaSlots";
import { runningSlot, upcomingSlotsFor } from "@/lib/umpireRota";
import { courtKey } from "@/lib/matchView";
import type { MyRotaSlot } from "@/services/tournament/rota";

const SETUP_STORAGE_KEY = "umpire_setup_matches_v1";

export function UmpireTab({
  tournamentOnly = false,
  tournamentId,
  tournament,
  onOpenPractice,
}: {
  tournamentOnly?: boolean;
  tournamentId?: string;
  tournament?: any;
  /** Opens umpire practice (the umpire page only). */
  onOpenPractice?: () => void;
}) {
  const { session, isUmpire, profile } = useAuth();
  const hasGlobalElevatedRole = isUmpire && (
    profile?.role === 'master_admin' || profile?.role === 'admin' || profile?.role === 'umpire'
  );
  const [isTournamentOfficial, setIsTournamentOfficial] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const pid = profile?.id;
    if (!tournamentId || !pid) { setIsTournamentOfficial(false); return; }
    (async () => {
      try {
        const isOfficial = await teamService.checkIsOfficial(tournamentId, pid);
        if (!cancelled) setIsTournamentOfficial(isOfficial);
      } catch {
        if (!cancelled) setIsTournamentOfficial(false);
      }
    })();
    return () => { cancelled = true; };
  }, [tournamentId, profile?.id]);
  // Officials added to a tournament (no club umpire role) can run its matches too.
  const officialIdsQuery = useMyOfficialTournamentIds();
  const officialIds = officialIdsQuery.data ?? [];
  const officialOnly = !hasGlobalElevatedRole && officialIds.length > 0;
  const hasElevatedRole = hasGlobalElevatedRole || isTournamentOfficial || (!tournamentId && officialOnly);
  const [hasActiveTournament, setHasActiveTournament] = useState(Boolean(tournamentId));
  const canRunTournament = hasElevatedRole && hasActiveTournament;
  const [activeMatches, setActiveMatches] = useState<(BwfMatchState | MatchEditState | TournamentMatchForUmpire)[]>(() => {
    // Restore any setup-state matches from localStorage on first render
    try {
      const saved = localStorage.getItem(SETUP_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  // The open match is a history step (lib back-navigation rule): opening a
  // match from the list adds an entry, so the phone's Back key and the
  // browser's Back return to the list instead of leaving the page. Switching
  // between open matches, closing one and auto-selecting replace the entry.
  const matchStep = useHistoryStep<number>(
    "umpire-match",
    () => {
      // Restore last active tab index
      try {
        const saved = localStorage.getItem(SETUP_STORAGE_KEY);
        const matches = saved ? JSON.parse(saved) : [];
        return matches.length > 0 ? 0 : -1;
      } catch {
        return -1;
      }
    },
    (index) => (index >= 0 ? -1 : undefined),
  );
  const activeMatchIndex = matchStep.value;
  const setActiveMatchIndex = (next: number) => {
    const opening = matchStep.value < 0 && next >= 0;
    matchStep.go(next, { replace: !opening });
  };
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const resetUmpireStore = useUmpireStore((s) => s.reset);

  // Auto-select the first match if we just loaded some and none was selected
  useEffect(() => {
    if (activeMatches.length > 0 && activeMatchIndex === -1 && activeMatches.length === 1) {
      matchStep.go(0, { replace: true });
    }
  }, [activeMatches.length, activeMatchIndex]);

  // Persist setup-state matches to localStorage whenever they change
  useEffect(() => {
    try {
      // Only save BwfMatchState entries (friendly setup matches), not tournament matches
      const toSave = activeMatches.filter((m): m is BwfMatchState => 
        !('match_code' in m) && (m as BwfMatchState).status === 'setup'
      );
      if (toSave.length > 0) {
        localStorage.setItem(SETUP_STORAGE_KEY, JSON.stringify(toSave));
      } else {
        // Clear storage once matches progress past setup
        localStorage.removeItem(SETUP_STORAGE_KEY);
      }
    } catch {
      /* intentional — localStorage unavailable in private mode or quota exceeded */
    }
  }, [activeMatches]);

  const [resolvedTournamentId, setResolvedTournamentId] = useState<string | undefined>(tournamentId);

  // Check if there's an active tournament
  useEffect(() => {
    if (tournamentId) {
      setResolvedTournamentId(tournamentId);
      setHasActiveTournament(true);
      return;
    }
    // Club umpires get the active tournament; officials get the active one they officiate.
    const pick = officialOnly ? fetchActiveTournamentIdAmong(officialIds) : fetchActiveTournamentId();
    pick.then((id) => {
      setHasActiveTournament(Boolean(id));
      setResolvedTournamentId(id ?? undefined);
    });
  }, [tournamentId, officialOnly, officialIds.join(",")]);

  useEffect(() => {
    if (!session?.user?.id) return;
    const key = sessionStorage.getItem("umpire_takeover_key");
    if (!key) return;
    sessionStorage.removeItem("umpire_takeover_key");
    getLiveMatchesFromSiteData().then((val) => {
      const m = val?.[key] as BwfMatchState | undefined;
      if (m && m.status && m.status !== "setup") {
        setActiveMatches((prev) => [...prev, m]);
      }
    });
  }, [session?.user?.id]);

  useEffect(() => {
    if (!session?.user?.id) return;

    getLiveMatchesFromSiteData().then((val) => {
      if (val && typeof val === 'object') {
        const myMatches = Object.values(val).filter(
          (m: any) => m && m.umpireId === session.user.id
            && (!tournamentId || m.tournamentId === tournamentId)
        ) as BwfMatchState[];

        if (myMatches.length > 0) {
          setActiveMatches((prev) => {
            const existingIds = new Set(prev.map(p => (p as any).id));
            const newMatches = myMatches.filter(m => !existingIds.has(m.id));
            return [...prev, ...newMatches];
          });
        }
      }
    });

    fetchSiteData<{ maintenanceMode?: boolean }>("club_settings", null)
      .then((data) => {
        if (data?.maintenanceMode) {
          setMaintenanceMode(true);
        }
      })
      .catch(() => { /* settings unreachable: carry on without maintenance mode */ });

    // The realtime subscription handles remote takeover requests or external updates
    const unsub = subscribeToLiveMatches((newValue) => {
      if (newValue) {
        setActiveMatches((prev) => {
          return prev.map(m => {
            const matchId = (m as any).id;
            const updated = (newValue as Record<string, BwfMatchState>)[matchId];
            return updated && updated.umpireId === session.user.id 
              ? updated 
              : m;
          });
        });
      }
    });

    return () => {
      unsub();
    };
  }, [session?.user?.id]);

  // Rota: the official's own slots (this tournament's only, on its page). A
  // running slot with a court starts the match list on that court; "Show
  // Court N matches" applies it again (a new preset id).
  const rotaQuery = useMyRotaSlots();
  // Ticks only on the match list, not while a match is being scored.
  const now = useNow(30_000, activeMatches.length === 0 || activeMatchIndex === -1);
  const myRotaIds = [session?.user?.id, profile?.id].filter((x): x is string => !!x);
  const mySlots = upcomingSlotsFor(rotaQuery.data?.slots ?? [], myRotaIds, now)
    .filter((s) => !tournamentId || s.tournament_id === tournamentId);
  const currentSlot = runningSlot(mySlots, now);
  const [presetNonce, setPresetNonce] = useState(0);
  const tournamentListRef = useRef<HTMLDivElement | null>(null);
  const currentSlotCourt = currentSlot ? courtKey(currentSlot.court) : null;
  const presetCourt = currentSlot && currentSlotCourt
    ? { id: `${currentSlot.id}:${presetNonce}`, tournamentId: currentSlot.tournament_id, court: currentSlotCourt, showList: presetNonce > 0 }
    : null;
  const showSlotCourt = (_slot: MyRotaSlot) => {
    setPresetNonce((n) => n + 1);
    window.setTimeout(() => tournamentListRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  if (!session) return null;

  const removeMatch = (indexToRemove: number) => {
    setActiveMatches((prev) => {
      const newMatches = prev.filter((_, i) => i !== indexToRemove);
      if (newMatches.length === 0) {
        setActiveMatchIndex(-1);
        try { localStorage.removeItem(SETUP_STORAGE_KEY); } catch { /* intentional — localStorage unavailable */ }
      } else if (activeMatchIndex === indexToRemove) {
        setActiveMatchIndex(Math.max(0, indexToRemove - 1));
      } else if (activeMatchIndex > indexToRemove) {
        setActiveMatchIndex(activeMatchIndex - 1);
      }
      return newMatches;
    });
    resetUmpireStore();
  };

  const startMatch = async (m: any) => {
    try { localStorage.removeItem(SETUP_STORAGE_KEY); } catch { /* intentional — localStorage unavailable */ }
    resetUmpireStore();

    if (m.status === "in_progress" && m.match_code) {
      // Same resume rules as everywhere else (lib/umpire/resumeMatch): the live
      // snapshot with fresh team names, else the score still on the match row.
      const resumed = await loadResumeState(m as ResumableRow, {
        id: session!.user.id,
        name: profile?.full_name || session!.user.email?.split("@")[0] || "Umpire",
      });
      if (resumed.state) {
        const state = resumed.state;
        setActiveMatches(prev => {
          setActiveMatchIndex(prev.length);
          return [...prev, state];
        });
        if (resumed.notice) toast(resumed.notice, { duration: 10000, icon: "⚠️" });
        return;
      }
    }

    setActiveMatches(prev => {
      // If this match is already in activeMatches, switch to it
      const existingIdx = prev.findIndex(item => ('id' in item && 'id' in m && item.id === m.id));
      if (existingIdx !== -1) {
        // Replace existing with the newly passed state (e.g. edit state) and switch tab
        const updated = [...prev];
        updated[existingIdx] = m;
        setActiveMatchIndex(existingIdx);
        return updated;
      }
      setActiveMatchIndex(prev.length);
      return [...prev, m];
    });
  };

  const showNewMatch = activeMatches.length === 0 || activeMatchIndex === -1;
  const currentMatch = activeMatches[activeMatchIndex];
  const isEditMatch = Boolean(currentMatch && 'is_edit_mode' in currentMatch && (currentMatch as any).is_edit_mode);
  const isTournamentMatch = !isEditMatch && Boolean(currentMatch && 'id' in currentMatch && 'match_code' in currentMatch);


  return (
    <div className="w-full max-w-5xl mx-auto p-2 sm:p-4 space-y-6">
      {/* Tabs - Only show when there are in-progress or queued active matches */}
      {activeMatches.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-border pb-2">
          {activeMatches.map((m, idx) => {
            let mLabel = `Match ${idx + 1}`;
            if ('category' in m) {
              const num = ('match_code' in m && m.match_code) ? m.match_code : ('matchNumber' in m && m.matchNumber) ? m.matchNumber : `${idx + 1}`;
              mLabel = `${m.category} ${num}`;
            }
            return (
              <button
                key={('id' in m ? m.id : idx)}
                onClick={() => setActiveMatchIndex(idx)}
                className={`whitespace-nowrap px-4 py-2 rounded-xl text-xs font-black transition-all border ${
                  activeMatchIndex === idx
                    ? "bg-primary text-primary-foreground border-primary shadow-sm shadow-primary/20"
                    : "bg-card border-border text-muted-foreground hover:text-soft hover:bg-muted"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span>{mLabel}</span>
                  <div 
                    onClick={(e) => { e.stopPropagation(); removeMatch(idx); }}
                    className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-media/20 text-current transition"
                  >
                    <span className="text-xs">×</span>
                  </div>
                </div>
              </button>
            );
          })}
          <button
            onClick={() => {
              try { localStorage.removeItem(SETUP_STORAGE_KEY); } catch { /* intentional — localStorage unavailable */ }
              resetUmpireStore();
              setActiveMatchIndex(-1);
            }}
            className={`whitespace-nowrap px-4 py-2 rounded-xl text-xs font-black transition-all border flex items-center gap-1.5 ${
              showNewMatch
                ? "bg-muted border-border-strong text-foreground shadow-xs"
                : "bg-card border-border text-muted-foreground hover:text-soft hover:bg-muted"
            }`}
          >
            <span className="text-sm leading-none">+</span> New Match
          </button>
        </div>
      )}

      {!showNewMatch && currentMatch && (
        <div className="relative border border-border-strong rounded-[2rem] overflow-hidden bg-card shadow-xl">
          <UmpireEngine
            key={('id' in currentMatch ? currentMatch.id : activeMatchIndex)}
            userId={session.user.id}
            userEmail={session.user.email!}
            userName={profile?.full_name || session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || "Guest"}
            isTournamentUmpire={canRunTournament}
            initialMatchState={isTournamentMatch ? null : currentMatch as BwfMatchState | MatchEditState}
            tournamentMatch={isTournamentMatch ? currentMatch as TournamentMatchForUmpire : undefined}
            onClose={() => removeMatch(activeMatchIndex)}
          />
        </div>
      )}

      {showNewMatch && (
        <div className="space-y-6">
          {/* The official's rota slots: today's and upcoming */}
          <MyRotaSlotsCard
            slots={mySlots}
            now={now}
            onShowCourt={canRunTournament && hasActiveTournament ? showSlotCourt : undefined}
            showTournament={!tournamentId}
          />

          {/* Umpire Hub Compact Header & Actions */}
          <div className="relative overflow-hidden bg-gradient-to-br from-card/90 to-background/90 rounded-2xl p-4 sm:p-5 shadow-lg border border-border">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-primary/10 border border-primary/20 text-primary text-[10px] font-black uppercase tracking-wider">
                    <Swords className="w-3 h-3" />
                    Umpire Desk
                  </span>
                  <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight">
                    Start or Officiate Match
                  </h2>
                </div>
                <p className="text-xs text-muted-foreground">
                  {tournamentId
                    ? "Pick a match below to score it live."
                    : "Pick a tournament match to score it live, or open a scoreboard for a friendly game (friendly scores aren't saved)."}
                </p>
              </div>

              {!tournamentId && (
              <div className="shrink-0 flex flex-col sm:flex-row gap-2">
                {/* Umpire practice: sample match, tips and quiz; writes nothing. */}
                {onOpenPractice && (
                  <button
                    type="button"
                    onClick={onOpenPractice}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl border border-primary/40 bg-primary/10 text-primary font-black text-xs hover:bg-primary/20 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <GraduationCap className="w-3.5 h-3.5" aria-hidden />
                    Practice
                  </button>
                )}
                {/* Friendly scoreboard: a live board for casual games; nothing is recorded. */}
                <button
                  onClick={() => startMatch({
                    id: crypto.randomUUID(),
                    is_edit_mode: false,
                  })}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-primary to-success text-primary-foreground font-black text-xs shadow-md shadow-primary/20 hover:scale-[1.02] active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Swords className="w-3.5 h-3.5" />
                  Friendly scoreboard
                </button>
              </div>
              )}
            </div>

            {/* Tournament Matches Section */}
            {hasActiveTournament && canRunTournament && (
              <div ref={tournamentListRef} className="mt-4 pt-3.5 border-t border-border/80 scroll-mt-4">
                <div className="flex items-center gap-2 mb-2.5">
                  <Trophy className="w-3.5 h-3.5 text-gold" />
                  <h3 className="text-xs font-black text-soft uppercase tracking-wider">Tournament Matches</h3>
                </div>
                <UmpireTournamentTab
                  onStartMatch={startMatch}
                  tournamentId={tournamentId ?? (officialOnly ? undefined : resolvedTournamentId)}
                  tournament={tournament}
                  allowedTournamentIds={!tournamentId && officialOnly ? officialIds : null}
                  presetCourt={presetCourt}
                />
              </div>
            )}

            {/* Informative banner when tournament umpiring is unavailable */}
            {!canRunTournament && (
              <div className="mt-6 rounded-2xl border border-border bg-background/40 p-4 flex gap-3 items-start">
                {!hasActiveTournament ? (
                  <>
                    <CalendarX className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-soft">No Active Tournament Scheduled</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Official tournament fixtures and line-ups appear automatically when a tournament is underway. You can always score friendly matches above.
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <Lock className="w-5 h-5 text-warning shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-warning">Only officials can score tournament matches</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Ask the tournament's organiser to add you as an Umpire or Referee (Manage → Officials), or ask the club for the umpire role.
                      </p>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Recent Submissions Log */}
          {hasActiveTournament && canRunTournament && (
            <RecentUmpireMatches
              isTournament={true}
              tournamentId={resolvedTournamentId}
              onEdit={startMatch}
            />
          )}
        </div>
      )}
    </div>
  );
}

type RecentMatch = {
  id: string;
  player1_id: string | null;
  player2_id: string | null;
  team1_partner_id: string | null;
  team2_partner_id: string | null;
  winner_id: string | null;
  score: string;
  sets_history: string[] | null;
  round: string;
  is_friendly: boolean | null;
  category: string;
  created_at: string;
  player1: { full_name: string; gender?: string | null } | null;
  player2: { full_name: string; gender?: string | null } | null;
  partner1: { full_name: string; gender?: string | null } | null;
  partner2: { full_name: string; gender?: string | null } | null;
  team1_label?: string;
  team2_label?: string;
  match_code?: string | null;
};

function RecentUmpireMatches({ 
  onEdit, 
  isTournament,
  tournamentId
}: { 
  onEdit: (m: MatchEditState) => void;
  isTournament: boolean;
  tournamentId?: string;
}) {
  const { profile, isAdmin } = useAuth();
  const [recent, setRecent] = useState<RecentMatchData[]>([]);
  const [isExpanded, setIsExpanded] = useState(true);

  const [filterFormat, setFilterFormat] = useState<string>("ALL");
  const [filterScoredByMe, setFilterScoredByMe] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState<number>(8);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!profile?.id) return;
    const fetchRecent = async () => {
      try {
        const data = await fetchRecentCompletedMatches({
          isTournament,
          tournamentId,
          limit: isAdmin ? 500 : 100,
        });
        setRecent(data as any);
      } catch (err) {
        console.error("Failed to load match submissions:", err);
        if (intervalRef.current) clearInterval(intervalRef.current);
      }
    };

    fetchRecent();
    intervalRef.current = setInterval(fetchRecent, 15000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [profile?.id, isAdmin, isTournament, tournamentId]);

  if (recent.length === 0) return null;

  // Filter pipeline
  const filteredMatches = recent.filter(m => {
    const isByeMatch = isByeLabel(m.team1_label) || isByeLabel(m.team2_label) || m.score === "BYE";
    if (isByeMatch) return false;

    // Filter by Scored By Me
    if (filterScoredByMe && profile?.id && m.scored_by !== profile.id) {
      return false;
    }

    // Resolve Category
    const p1g = m.player1?.gender?.toLowerCase();
    const p2g = m.player2?.gender?.toLowerCase();
    const p3g = m.partner1?.gender?.toLowerCase();
    const p4g = m.partner2?.gender?.toLowerCase();

    let matchFormat = (m.category || "").toUpperCase();
    if (matchFormat === "DOUBLES" || (!matchFormat && (m.partner1 || m.partner2))) {
      const t1HasM = p1g === "male" || p3g === "male";
      const t1HasF = p1g === "female" || p3g === "female";
      const t2HasM = p2g === "male" || p4g === "male";
      const t2HasF = p2g === "female" || p4g === "female";
      if (t1HasM && t1HasF && t2HasM && t2HasF) matchFormat = "XD";
      else if (p1g === "female" && p3g === "female") matchFormat = "WD";
      else matchFormat = "MD";
    } else if (matchFormat === "SINGLES" || !matchFormat) {
      if (p1g === "female" || p2g === "female") matchFormat = "WS";
      else matchFormat = "MS";
    }

    if (filterFormat !== "ALL" && matchFormat !== filterFormat) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const p1Name = m.player1?.full_name?.toLowerCase() || "";
      const p2Name = m.player2?.full_name?.toLowerCase() || "";
      const p3Name = m.partner1?.full_name?.toLowerCase() || "";
      const p4Name = m.partner2?.full_name?.toLowerCase() || "";
      const t1Label = m.team1_label?.toLowerCase() || "";
      const t2Label = m.team2_label?.toLowerCase() || "";
      const mCode = m.match_code?.toLowerCase() || "";
      const teamAName = m.tie?.team_a?.name?.toLowerCase() || "";
      const teamBName = m.tie?.team_b?.name?.toLowerCase() || "";

      if (
        !p1Name.includes(q) && 
        !p2Name.includes(q) && 
        !p3Name.includes(q) && 
        !p4Name.includes(q) && 
        !t1Label.includes(q) && 
        !t2Label.includes(q) &&
        !mCode.includes(q) &&
        !teamAName.includes(q) &&
        !teamBName.includes(q)
      ) {
        return false;
      }
    }

    return true;
  });

  const displayedMatches = filteredMatches.slice(0, visibleCount);

  return (
    <div className="bg-card rounded-[2rem] p-5 sm:p-6 shadow-xl border border-border space-y-4">
      {/* Header Bar */}
      <div 
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer select-none"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/10 text-primary">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-xl font-black text-foreground flex items-center gap-2">
              Recent Submissions
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border-strong/60 font-mono">
                {filteredMatches.length}
              </span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live score submissions with a 10-minute edit grace period and scorecard review.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <div className="p-1.5 rounded-full hover:bg-muted transition text-muted-foreground">
            {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>
        </div>
      </div>

      {/* Filter and Search Bar (Kept accessible when expanded) */}
      {isExpanded && (
        <div className="pt-2 border-t border-border/80 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Search Input */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search player, team, code, rubber..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-background/60 text-foreground text-xs rounded-xl border border-border pl-9 pr-3 py-2 outline-none focus:border-primary transition"
              />
            </div>

            {/* Filter Toggle: All vs Scored By Me */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterScoredByMe(!filterScoredByMe)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border ${
                  filterScoredByMe
                    ? "bg-primary text-primary-foreground border-primary font-black shadow-xs"
                    : "bg-muted/80 text-muted-foreground border-border-strong/60 hover:text-soft"
                }`}
              >
                <User className="w-3.5 h-3.5" />
                <span>My Submissions Only</span>
              </button>

              {/* Category Pills */}
              <div className="flex flex-wrap bg-background/80 p-1 rounded-xl border border-border">
                {["ALL", "MS", "WS", "MD", "WD", "XD"].map(f => (
                  <button
                    key={f}
                    onClick={() => setFilterFormat(f)}
                    className={`px-3 py-1 rounded-lg text-xs font-black whitespace-nowrap transition-all ${
                      filterFormat === f 
                        ? "bg-primary text-primary-foreground shadow-xs" 
                        : "text-muted-foreground hover:text-soft"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Results Grid */}
          {filteredMatches.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-border rounded-2xl bg-background/30">
              <Filter className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-bold text-muted-foreground">No submissions matching criteria</p>
              <p className="text-xs text-muted-foreground mt-1">Try resetting category or search filters.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 pt-1">
              {displayedMatches.map(m => (
                <RecentMatchCard
                  key={m.id}
                  match={m}
                  isAdmin={isAdmin}
                  currentUserId={profile?.id}
                  onEdit={onEdit}
                />
              ))}

              {/* Load More Button if results exceed initial page */}
              {filteredMatches.length > visibleCount && (
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount(prev => prev + 8)}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-muted hover:bg-muted-strong text-soft hover:text-foreground border border-border-strong transition"
                  >
                    Load More Submissions ({filteredMatches.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
