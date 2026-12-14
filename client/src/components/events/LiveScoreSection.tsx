import { useState, useEffect, useRef } from "react";
import { Activity, ShieldCheck, Loader2, Volume2, VolumeX, Smartphone, Zap, CalendarDays } from "lucide-react";
import { toast } from "sonner";
import {
  MatchService,
  fetchTodayTournamentMatches,
  fetchUpcomingPlayerTournamentMatches,
  setUserMatchNotification,
  getLiveMatchesFromSiteData,
  requestLiveMatchTakeover,
  setMatchAlert,
  subscribeToLiveMatches,
} from "@/services/matchService";
import { feedService } from "@/services/feedService";
import { submitTournamentMatch } from "@/services/tournamentService";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useUserMatchAlerts } from "@/hooks/useUserMatchAlerts";
import { playSmashSound } from "@/lib/sounds";
import type { BwfMatchState } from "@/types/umpire";
import { NotificationModal } from "./NotificationModal";
import { MatchSection } from "@/components/tournament/MatchSection";
import { MatchBroadcastCard } from "./live-score/MatchBroadcastCard";

/**
 * Real-time broadcast cards for matches being scored right now.
 * On a tournament page (tournamentId set) the section disappears while nothing
 * is broadcasting, and reports how many cards it shows via onLiveCount so the
 * Match Centre below doesn't repeat them.
 */
export function LiveScoreSection({ tournamentId, onLiveCount }: { tournamentId?: string; onLiveCount?: (count: number) => void } = {}) {
  const { session, profile, isAdmin, isUmpire } = useAuth();
  const matchAlerts = useUserMatchAlerts(session?.user?.id);
  const [, navigate] = useLocation();
  const [liveMatches, setLiveMatches] = useState<Record<string, BwfMatchState>>({});
  const [todayMatches, setTodayMatches] = useState<any[]>([]);
  const [todayMatchesLoading, setTodayMatchesLoading] = useState(true);
  const [picks, setPicks] = useState<Record<string, 1 | 2>>({});
  const [revealedMatchIds, setRevealedMatchIds] = useState<Record<string, boolean>>({});

  const [myMatches, setMyMatches] = useState<any[]>([]);
  const [myMatchesLoading, setMyMatchesLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"my" | "today">("my");

  useEffect(() => {
    feedService.getPollRevealedMatches().then((revealed) => {
      setRevealedMatchIds(revealed);
    }).catch(console.error);

    const unsubscribe = feedService.subscribeToPollRevealedMatches((revealed) => {
      setRevealedMatchIds(revealed);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const toggleRevealMatchPoll = async (matchId: string) => {
    const nextState = { ...revealedMatchIds, [matchId]: !revealedMatchIds[matchId] };
    setRevealedMatchIds(nextState);
    try {
      await feedService.setPollRevealedMatches(nextState);
    } catch (err) {
      console.error("Failed to update poll revealed matches:", err);
    }
  };

  useEffect(() => {
    const allMatches = [...todayMatches, ...myMatches];
    if (!profile?.id || allMatches.length === 0) return;
    const ids = Array.from(new Set(allMatches.map(m => m.id)));
    feedService.getLiveMatchPicks(profile.id, ids).then((map) => {
      setPicks(map);
    }).catch(console.error);
  }, [profile?.id, todayMatches, myMatches]);

  const handlePick = async (matchId: string, team: 1 | 2) => {
    if (!profile?.id || picks[matchId]) return;
    setPicks(prev => ({ ...prev, [matchId]: team }));
    try {
      await feedService.saveLiveMatchPick(matchId, profile.id, team);
    } catch (error: any) {
      if (error?.code === '23505') {
        toast.success("Your vote is already recorded!");
      } else {
        toast.error(`Failed to submit vote: ${error?.message || "error"}`);
        setPicks(prev => { const next = { ...prev }; delete next[matchId]; return next; });
      }
    }
  };

  useEffect(() => {
    const loadTodayMatches = async () => {
      try {
        const data = await fetchTodayTournamentMatches();
        data.sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
        setTodayMatches(data);
      } catch (e) {
        console.error("Failed to load today matches", e);
      } finally {
        setTodayMatchesLoading(false);
      }
    };
    loadTodayMatches();
  }, []);

  useEffect(() => {
    const loadMyMatches = async () => {
      if (!profile?.id) {
        setMyMatches([]);
        setMyMatchesLoading(false);
        return;
      }
      setMyMatchesLoading(true);
      try {
        const data = await fetchUpcomingPlayerTournamentMatches(profile.id);
        data.sort((a, b) => {
          if (!a.scheduled_at) return 1;
          if (!b.scheduled_at) return -1;
          return new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime();
        });
        setMyMatches(data);
      } catch (e) {
        console.error("Failed to load my matches", e);
      } finally {
        setMyMatchesLoading(false);
      }
    };
    loadMyMatches();
  }, [profile?.id]);

  const [voiceEnabled, setVoiceEnabled] = useState(() => localStorage.getItem("live_voice") === "true");
  const [flashEnabled, setFlashEnabled] = useState(() => localStorage.getItem("live_flash") !== "false");
  const [vibrateEnabled, setVibrateEnabled] = useState(() => localStorage.getItem("live_vibrate") !== "false");

  useEffect(() => { localStorage.setItem("live_voice", String(voiceEnabled)); }, [voiceEnabled]);
  useEffect(() => { localStorage.setItem("live_flash", String(flashEnabled)); }, [flashEnabled]);
  useEffect(() => { localStorage.setItem("live_vibrate", String(vibrateEnabled)); }, [vibrateEnabled]);
  const [takeoverTarget, setTakeoverTarget] = useState<BwfMatchState | null>(null);
  // The live subscription below is set up once, so it reads the target through a ref.
  const takeoverTargetRef = useRef<BwfMatchState | null>(null);
  takeoverTargetRef.current = takeoverTarget;
  const prevScoresRef = useRef<Record<string, { t1: number; t2: number }>>({});
  const killedMatchesRef = useRef<Set<string>>(new Set());
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  
  const [notifMatchTarget, setNotifMatchTarget] = useState<string | null>(null);

  const handleSaveNotif = async (mins: number) => {
    if (!session?.user?.id || !notifMatchTarget) return;
    try {
      await setUserMatchNotification(session.user.id, notifMatchTarget, mins);
    } catch (e: any) {
      toast.error("Failed to set alert: " + e.message);
    }
  };

  // ── Open the match on the officiating screen (it resumes from the live snapshot) ──
  // This used to fire an "openUmpireTab" event that nothing listened for.
  const handleForceTakeover = (matchId: string) => {
    setTakeoverTarget(null);
    navigate(`/officiate?match=${encodeURIComponent(matchId)}`);
  };
  
  const handleTakeoverRequest = (match: BwfMatchState) => {
    if (session?.user?.id === match.id || session?.user?.id === match.umpireId) {
      // You are already the umpire, just enter
      handleForceTakeover(match.id);
      return;
    }
    setTakeoverTarget(match);
  };

  const sendTakeoverRequest = async (matchId: string) => {
    try {
      await requestLiveMatchTakeover(matchId);
      toast.success("Takeover request sent!", { description: "Scoring opens for you once the umpire hands it over." });
    } catch (err: any) {
      toast.error("Failed to send takeover request: " + (err?.message || "error"));
    }
  };

  const fetchLiveMatches = async () => {
    try {
      const data = await getLiveMatchesFromSiteData();
      if (data) {
        // Seed baseline scores so the first load doesn't trigger sounds
        const matches: Record<string, BwfMatchState> = data as any;
        if (killedMatchesRef.current) {
          Array.from(killedMatchesRef.current).forEach(id => delete matches[id]);
        }
        Object.values(matches).forEach((m) => {
          prevScoresRef.current[m.id] = { t1: m.t1.score, t2: m.t2.score };
        });
        setLiveMatches(matches);
      }
    } catch (e) {
      if (pollRef.current) clearInterval(pollRef.current);
    }
  };

  useEffect(() => {
    // Restore killed matches from sessionStorage on mount
    const savedKilled = sessionStorage.getItem("killed_match_ids");
    if (savedKilled) {
      try {
        const killed = JSON.parse(savedKilled);
        killed.forEach((id: string) => killedMatchesRef.current.add(id));
      } catch (e) {
        console.error("Failed to restore killed matches", e);
      }
    }

    fetchLiveMatches();

    // Realtime subscription for immediate updates
    const unsubscribe = subscribeToLiveMatches((payloadValue) => {
      const newMatches: Record<string, BwfMatchState> = payloadValue as any;
      if (killedMatchesRef.current) {
        Array.from(killedMatchesRef.current).forEach(id => delete newMatches[id]);
      }
      // Play smash sound whenever any match score changes
      Object.values(newMatches).forEach((m) => {
        const prev = prevScoresRef.current[m.id];
        if (prev && m.status === "playing" && (m.t1.score !== prev.t1 || m.t2.score !== prev.t2)) {
          playSmashSound();
        }
        prevScoresRef.current[m.id] = { t1: m.t1.score, t2: m.t2.score };
        
        // Handed over to us (transfer_match_scorer moves the scorer and clears the request).
        const target = takeoverTargetRef.current;
        if (target && target.id === m.id && m.umpireId && m.umpireId === session?.user?.id && target.umpireId !== m.umpireId) {
          toast.success("The match was handed to you");
          handleForceTakeover(m.id);
        } else if (target && target.id === m.id && m.takeoverRequest?.requesterId === session?.user?.id) {
          // Check if our takeover request was approved or rejected
          if (m.takeoverRequest.status === "approved") {
            toast.success(`${m.umpireName} approved your request!`);
            handleForceTakeover(m.id);
          } else if (m.takeoverRequest.status === "rejected") {
            toast.error(`${m.umpireName} rejected your takeover request.`);
            setTakeoverTarget(null);
          }
        }
      });
      setLiveMatches(newMatches);
    });

    // Polling fallback every 5s in case realtime subscription lags
    pollRef.current = setInterval(fetchLiveMatches, 5_000);

    return () => {
      unsubscribe();
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // ── Admin: remove a broadcast from site_data ──
  const handleKill = async (matchId: string) => {
    const originalMatch = liveMatches[matchId];

    // 1. Optimistic UI update & ignore list
    killedMatchesRef.current.add(matchId);
    let parsedKilled: string[] = [];
    try {
      parsedKilled = JSON.parse(sessionStorage.getItem("killed_match_ids") || "[]");
    } catch (e) {
      parsedKilled = [];
    }
    const killed = new Set<string>(parsedKilled);
    killed.add(matchId);
    sessionStorage.setItem("killed_match_ids", JSON.stringify(Array.from(killed)));

    setLiveMatches(prev => {
      const next = { ...prev };
      delete next[matchId];
      return next;
    });

    try {
      // 2. Use MatchService to remove the live match via RPC
      await MatchService.removeLiveMatch(matchId);

      // 3. Verify deletion by checking the database
      await new Promise(resolve => setTimeout(resolve, 500)); // Wait for realtime sync
      const data = await getLiveMatchesFromSiteData();
      if (data && data[matchId]) {
        throw new Error("Deletion verification failed - match still exists in database");
      }

      console.log("Match deleted successfully:", matchId);
      toast.success("Broadcast removed");
    } catch (err: any) {
      console.error("Kill broadcast error:", err);

      // 4. Revert optimistic update on error
      if (originalMatch) {
        setLiveMatches(prev => ({ ...prev, [matchId]: originalMatch }));
      }
      killedMatchesRef.current.delete(matchId);
      killed.delete(matchId);
      sessionStorage.setItem("killed_match_ids", JSON.stringify(Array.from(killed)));

      toast.error("Failed to remove broadcast: " + (err?.message || "unknown error"));
    }
  };

  // ── Admin: enter final score → submit tournament result + remove broadcast ──
  const handleSubmit = async (m: BwfMatchState, winner: 1 | 2, setsText: string) => {
    const sets = setsText.split(",").map(s => s.trim()).filter(Boolean);
    try {
      if (m.isFriendly || !m.id) {
        // Friendly matches are not recorded anywhere; only end the broadcast.
        await handleKill(m.id);
        toast.info("Broadcast ended. Friendly results are not saved.");
        return;
      }

      await submitTournamentMatch({
        p_match_id: m.id,
        p_winner_side: winner,
        p_score: sets.join(", "),
        p_sets: sets,
        p_umpire_id: null,
      });
      const notifMsg = `🏆 Tournament Match: ${m.t1.p1Name}${m.t1.p2Name ? ` & ${m.t1.p2Name}` : ""} vs ${m.t2.p1Name}${m.t2.p2Name ? ` & ${m.t2.p2Name}` : ""} — ${sets.join(", ")}`;
      await setMatchAlert(notifMsg);

      await handleKill(m.id);
      toast.success("Match submitted & saved to profiles");
    } catch (err: any) {
      toast.error("Failed to submit: " + (err?.message || "unknown error"));
    }
  };

  const activeMatchList = Object.values(liveMatches).filter(match => {
    // Don't show killed matches even if they somehow make it back into liveMatches due to subscription timing
    if (killedMatchesRef.current.has(match.id)) return false;

    if (tournamentId) {
      const tournamentFromSchedule = todayMatches.find((row) => row.id === match.id)?.tournament_id;
      if (match.tournamentId !== tournamentId && tournamentFromSchedule !== tournamentId) return false;
    }

    if (!match.isFriendly) return true; // Tournaments are public
    if (isAdmin) return true;
    if (session?.user?.id === match.id) return true; // Umpire
    if (!profile) return false;

    const participants = [match.t1.p1Id, match.t1.p2Id, match.t2.p1Id, match.t2.p2Id].filter(Boolean);
    if (participants.includes(profile.id)) return true; // Player

    const buddies = profile.buddies || [];
    const following = profile.following || [];
    return participants.some(pid => buddies.includes(pid) || following.includes(pid));
  });

  const visibleLiveCount = activeMatchList.filter(m => m.status !== "setup").length;
  useEffect(() => {
    onLiveCount?.(visibleLiveCount);
  }, [visibleLiveCount, onLiveCount]);

  return (
    <div className="w-full max-w-5xl mx-auto space-y-2">
      {visibleLiveCount > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 mb-2 px-4">
          <button
            onClick={() => {
              if (!voiceEnabled && window.speechSynthesis) {
                const u = new SpeechSynthesisUtterance("");
                u.volume = 0;
                window.speechSynthesis.speak(u);
              }
              setVoiceEnabled(!voiceEnabled);
            }}
            className={`flex justify-center items-center gap-1.5 px-3 h-7 rounded-xl border text-[10px] uppercase tracking-wider font-bold transition-colors ${
              voiceEnabled ? 'bg-primary/20 text-primary border-primary/50 hover:bg-primary/30' : 'bg-muted text-muted-foreground border-border-strong hover:bg-muted-strong'
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
            <span className="leading-none pt-[1px]">Voice</span>
          </button>
          <button
            onClick={() => setFlashEnabled(!flashEnabled)}
            className={`flex justify-center items-center gap-1.5 px-3 h-7 rounded-xl border text-[10px] uppercase tracking-wider font-bold transition-colors ${
              flashEnabled ? 'bg-primary/20 text-primary border-primary/50 hover:bg-primary/30' : 'bg-muted text-muted-foreground border-border-strong hover:bg-muted-strong'
            }`}
          >
            <Zap className="w-3 h-3" />
            <span className="leading-none pt-[1px]">Flash</span>
          </button>
          <button
            onClick={() => setVibrateEnabled(!vibrateEnabled)}
            className={`flex justify-center items-center gap-1.5 px-3 h-7 rounded-xl border text-[10px] uppercase tracking-wider font-bold transition-colors ${
              vibrateEnabled ? 'bg-primary/20 text-primary border-primary/50 hover:bg-primary/30' : 'bg-muted text-muted-foreground border-border-strong hover:bg-muted-strong'
            }`}
          >
            <Smartphone className="w-3 h-3" />
            <span className="leading-none pt-[1px]">Vibrate</span>
          </button>
        </div>
      )}

      {!(tournamentId && visibleLiveCount === 0) && <MatchSection 
        title="Live Matches" 
        icon={<Activity className="w-5 h-5 text-danger animate-pulse" />} 
        matches={activeMatchList.filter(m => m.status !== "setup")} 
        defaultExpanded={true} 
        renderMatchCard={(m) => (
          <MatchBroadcastCard 
            key={m.id} 
            match={m} 
            isAdmin={isAdmin} 
            isUmpire={isUmpire} 
            session={session} 
            voiceEnabled={voiceEnabled} 
            flashEnabled={flashEnabled} 
            vibrateEnabled={vibrateEnabled} 
            onKill={handleKill} 
            onSubmit={handleSubmit} 
            onTakeover={handleForceTakeover} 
            onTakeoverRequest={handleTakeoverRequest} 
          />
        )}
      />}

      {takeoverTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-media/60 backdrop-blur-sm p-4">
          <div className="bg-card border border-border rounded-3xl p-6 shadow-2xl max-w-sm w-full text-center space-y-4">
            <ShieldCheck className="w-12 h-12 text-primary mx-auto opacity-50 mb-2" />
            <h3 className="text-xl font-black text-foreground">Match Handover</h3>
            
            {takeoverTarget.takeoverRequest?.requesterId === session?.user?.id && takeoverTarget.takeoverRequest?.status === "pending" ? (
              <div className="space-y-4 pt-2">
                <Loader2 className="w-8 h-8 text-primary animate-spin mx-auto" />
                <p className="text-sm text-soft">
                  Waiting for <span className="font-bold text-winner">{takeoverTarget.umpireName}</span> to approve your request...
                </p>
                <div className="flex flex-col gap-2 pt-2">
                  <button
                    onClick={() => setTakeoverTarget(null)}
                    className="w-full py-2.5 bg-muted hover:bg-muted-strong text-foreground font-bold text-sm rounded-xl transition"
                  >
                    Cancel Request
                  </button>
                  {isAdmin && (
                    <button
                      onClick={() => handleForceTakeover(takeoverTarget.id)}
                      className="w-full py-2.5 bg-danger/15 hover:bg-danger/25 border border-danger/40 text-danger font-bold text-sm rounded-xl transition mt-2"
                    >
                      Force Takeover (Admin)
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-soft">
                  You are about to take over umpiring from <span className="font-bold text-winner">{takeoverTarget.umpireName}</span>.
                </p>
                <div className="flex flex-col gap-2 pt-2">
                  <button
                    onClick={() => sendTakeoverRequest(takeoverTarget.id)}
                    className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm rounded-xl transition shadow-lg"
                  >
                    Request Takeover
                  </button>
                  {isAdmin && (
                    <button
                      onClick={() => handleForceTakeover(takeoverTarget.id)}
                      className="w-full py-2.5 bg-danger/15 hover:bg-danger/25 border border-danger/40 text-danger font-bold text-sm rounded-xl transition mt-2"
                    >
                      Force Takeover (Admin)
                    </button>
                  )}
                  <button
                    onClick={() => setTakeoverTarget(null)}
                    className="w-full py-2.5 bg-muted hover:bg-muted-strong text-foreground font-bold text-sm rounded-xl transition mt-1"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <NotificationModal 
        isOpen={!!notifMatchTarget}
        onClose={() => setNotifMatchTarget(null)}
        onSave={handleSaveNotif}
        title="Match Reminder"
        defaultMins={15}
        matchTime={notifMatchTarget ? [...Object.values(liveMatches), ...todayMatches].find((m: any) => m.id === notifMatchTarget)?.scheduled_at : null}
      />
    </div>
  );
}
