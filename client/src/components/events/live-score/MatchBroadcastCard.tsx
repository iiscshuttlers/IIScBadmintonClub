import { useState, useEffect, useRef } from "react";
import { Trophy, Activity, Tv2, Trash2, Save, ShieldCheck, X, MonitorPlay, Bell, Loader2, Plus, ChevronDown, ChevronUp, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { setAdminPush } from "@/services/matchService";
import { feedService } from "@/services/feedService";
import { useLocation } from "wouter";
import { Capacitor } from "@capacitor/core";
import { TextToSpeech } from "@capacitor-community/text-to-speech";
import type { BwfMatchState } from "@/types/umpire";
import { useConfirm } from "@/contexts/ConfirmContext";

export function MatchBroadcastCard({
  match,
  isAdmin,
  isUmpire,
  session,
  voiceEnabled,
  flashEnabled,
  vibrateEnabled,
  onKill,
  onSubmit,
  onTakeover,
  onTakeoverRequest,
}: {
  match: BwfMatchState;
  isAdmin: boolean;
  isUmpire: boolean;
  session: any;
  voiceEnabled: boolean;
  flashEnabled: boolean;
  vibrateEnabled: boolean;
  onKill: (matchId: string) => void;
  onSubmit: (m: BwfMatchState, winner: 1 | 2, setsText: string) => Promise<void>;
  onTakeover: (matchId: string) => void;
  onTakeoverRequest: (match: BwfMatchState) => void;
}) {
  const [, setLocation] = useLocation();
  const { confirm } = useConfirm();
  const [showAdminControls, setShowAdminControls] = useState(false);
  const [showAdminForm, setShowAdminForm] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [adminWinner, setAdminWinner] = useState<1 | 2 | null>(null);
  const [adminSets, setAdminSets] = useState<{t1: string, t2: string}[]>([]);
  const [sendingPush, setSendingPush] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [flashT1, setFlashT1] = useState(false);
  const [flashT2, setFlashT2] = useState(false);
  const prevScores = useRef({ t1: match.t1.score, t2: match.t2.score });

  const t1Label = match.t1.p1Name + (match.t1.p2Name ? ` & ${match.t1.p2Name}` : "");
  const t2Label = match.t2.p1Name + (match.t2.p2Name ? ` & ${match.t2.p2Name}` : "");

  useEffect(() => {
    if (match.status !== "playing") return;
    let scoredTeam = 0;
    if (match.t1.score > prevScores.current.t1) {
      if (flashEnabled) {
        setFlashT1(true);
        setTimeout(() => setFlashT1(false), 1000);
      }
      scoredTeam = 1;
    } else if (match.t2.score > prevScores.current.t2) {
      if (flashEnabled) {
        setFlashT2(true);
        setTimeout(() => setFlashT2(false), 1000);
      }
      scoredTeam = 2;
    }

    if (scoredTeam > 0) {
      if (vibrateEnabled && navigator.vibrate) navigator.vibrate(200);

      try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = "sine";
        osc.frequency.setValueAtTime(scoredTeam === 1 ? 880 : 1046, ctx.currentTime);
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2);
        osc.start();
        osc.stop(ctx.currentTime + 0.2);
        
        // CRITICAL FIX: Close the context after the beep to release the hardware slot limit
        setTimeout(() => {
          if (ctx.state !== "closed") {
            ctx.close().catch(console.error);
          }
        }, 300);
      } catch (e) {
        console.error("Audio beep failed", e);
      }

      if (voiceEnabled) {
        const t1Name = match.t1.p1Name + (match.t1.p2Name ? " and " + match.t1.p2Name : "");
        const t2Name = match.t2.p1Name + (match.t2.p2Name ? " and " + match.t2.p2Name : "");
        const sName = match.serverTeam === 1 ? t1Name : t2Name;
        const rName = match.serverTeam === 1 ? t2Name : t1Name;
        const sScore = match.serverTeam === 1 ? match.t1.score : match.t2.score;
        const rScore = match.serverTeam === 1 ? match.t2.score : match.t1.score;
        
        const text = `${sName}, ${sScore}, ${rName}, ${rScore}`;

        if (Capacitor.isNativePlatform()) {
          // Native robust TTS
          TextToSpeech.speak({
            text,
            lang: 'en-IN',
            rate: 0.9,
            pitch: 1.0,
            volume: 1.0,
            category: 'ambient',
          }).catch(console.error);
        } else if (window.speechSynthesis) {
          // Web fallback
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          const voices = window.speechSynthesis.getVoices();
          const indianVoice = voices.find(v => 
            (v.lang === 'en-IN' && (v.name.toLowerCase().includes('female') || v.name.toLowerCase().includes('zira') || v.name.toLowerCase().includes('aditi'))) || 
            v.lang === 'en-IN' || v.lang === 'hi-IN'
          );
          if (indianVoice) utterance.voice = indianVoice;
          utterance.rate = 0.65;
          window.speechSynthesis.speak(utterance);
        }
      }
    }
    prevScores.current = { t1: match.t1.score, t2: match.t2.score };
  }, [match.t1.score, match.t2.score, match.status, match.serverTeam, voiceEnabled, flashEnabled, vibrateEnabled]);

  const sendScorePush = async () => {
    setSendingPush(true);
    try {
      const scoreStr = `${match.t1.score} – ${match.t2.score}`;
      const setsStr = match.setsHistory.length ? ` (${match.setsHistory.join(", ")})` : "";
      const round = match.matchNumber || (match.isFriendly ? "Friendly" : "");
      const format = match.inferredCategory || match.category || "";

      const tournamentLine = match.isFriendly ? "🏸 Live Friendly" : `🏆 Live Tournament${format ? ` • ${format}` : ""}`;
      const roundLine = round ? `${round}` : "";
      const title = `${tournamentLine}${roundLine ? ` • ${roundLine}` : ""}`;
      const body = `${t1Label} vs ${t2Label} | ${scoreStr}${setsStr}`;

      await feedService.sendAnnouncement({
        title,
        body,
        admin_email: session?.user?.email ?? "umpire",
        data: { type: "live_score" },
      });

      await setAdminPush(title, body);

      toast.success("Score notification sent to all players!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to send push");
    } finally {
      setSendingPush(false);
    }
  };

  // Before the early return: hooks must run in the same order on every render,
  // or the card crashes when a match leaves "setup".
  const touchStartX = useRef<number | null>(null);

  if (match.status === "setup") return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };
  
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diffX = touchStartX.current - touchEndX;
    
    // threshold for swipe
    if (Math.abs(diffX) > 40) {
      setIsExpanded(!isExpanded);
    }
    touchStartX.current = null;
  };

  if (!isExpanded) {
    const renderTeamPlayers = (teamIdx: 1 | 2, align: "left" | "right") => {
      const team = teamIdx === 1 ? match.t1 : match.t2;
      if (team.teamName) {
        return <span className={`truncate w-full text-${align === "right" ? "right" : "left"}`}>{team.teamName}</span>;
      }
      
      const players = [team.p1Name, team.p2Name].filter(Boolean) as string[];
      const isServerTeam = match.status === "playing" && match.serverTeam === teamIdx;
      const isReceiverTeam = match.status === "playing" && match.serverTeam !== teamIdx;
      
      return (
        <div className={`flex flex-col gap-0.5 w-full ${align === "right" ? "items-end" : "items-start"}`}>
          {players.map((p, idx) => {
            const isServer = isServerTeam && match.serverPlayerIndex === idx;
            const isReceiver = isReceiverTeam && match.receiverPlayerIndex === idx;

            const serverDot = isServer ? (
              <span className="relative flex h-2 w-2 shrink-0" title="Serving">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
              </span>
            ) : null;

            const receiverDot = isReceiver ? (
              <span className="relative flex h-2 w-2 shrink-0" title="Receiving">
                <span className="relative inline-flex rounded-full h-2 w-2 bg-danger"></span>
              </span>
            ) : null;

            return (
              <div key={idx} className={`flex items-center gap-1.5 max-w-full ${align === "right" ? "justify-end" : "justify-start"}`}>
                {align === "left" && (
                  <div className="w-2 h-2 flex items-center justify-center shrink-0">
                    {serverDot || receiverDot}
                  </div>
                )}
                <span className={`truncate text-${align === "right" ? "right" : "left"}`}>{p}</span>
                {align === "right" && (
                  <div className="w-2 h-2 flex items-center justify-center shrink-0">
                    {serverDot || receiverDot}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    };

    return (
      <div 
        onClick={() => setIsExpanded(true)}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="bg-card border border-border rounded-xl p-3 text-foreground max-w-4xl mx-auto shadow hover:border-border-strong transition-all cursor-pointer relative overflow-hidden group select-none"
      >
        <div className={`absolute left-0 top-0 bottom-0 w-1 ${match.status === "finished" ? "bg-muted-strong" : "bg-primary animate-pulse"}`} />
        
        <div className="flex flex-row items-center justify-between gap-2 sm:gap-4 pl-1 sm:pl-2">
          <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
            
            <div className="flex flex-col min-w-0 shrink-0">
              <div className={`flex items-center gap-1.5 font-black uppercase tracking-widest text-[10px] sm:text-[10px] ${match.status === "finished" ? "text-muted-foreground" : ""}`}>
                {match.status === "finished" ? (
                  <>
                    <Trophy className="w-3 h-3 shrink-0" />
                    <span className="truncate">Match Concluded</span>
                  </>
                ) : (
                  <div className="flex items-center gap-1.5 bg-live/10 text-live px-2 py-0.5 rounded border border-live/20">
                    <span className="relative flex h-1.5 w-1.5 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-live opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-danger"></span>
                    </span>
                    <span className="truncate tracking-widest leading-none pt-0.5">LIVE</span>
                  </div>
                )}
                <span className="text-muted-foreground shrink-0">•</span>
                <span className="text-winner truncate">{match.isFriendly ? "Friendly" : match.matchNumber}</span>
              </div>
              <div className="text-[10px] sm:text-[10px] text-muted-foreground font-bold mt-0.5 truncate">
                {match.inferredCategory || match.category} • Umpire: <span className="text-info">{match.umpireName}</span>
              </div>
            </div>
            
            <div className="flex flex-row items-center justify-between sm:justify-end gap-2 sm:gap-3 flex-1 min-w-0 font-bold">
              <div className={`text-xs sm:text-sm text-right w-full flex justify-end ${match.winner === 1 ? 'text-winner' : 'text-soft'}`}>
                {renderTeamPlayers(1, "right")}
              </div>
              
              <div className="flex flex-col items-center shrink-0">
                {match.status === "finished" ? (
                  <div className="text-sm sm:text-base font-black tracking-widest text-winner bg-winner/10 px-3 py-1 rounded-lg border border-winner/20 shadow-inner">
                    {match.setsHistory.join(", ") || "Concluded"}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 bg-background px-3 py-1 rounded-lg border border-border shadow-inner">
                    <span className={`text-base sm:text-xl font-black tabular-nums ${match.winner === 1 ? 'text-winner' : 'text-foreground'}`}>{match.t1.score}</span>
                    <span className="text-muted-foreground text-[10px]">-</span>
                    <span className={`text-base sm:text-xl font-black tabular-nums ${match.winner === 2 ? 'text-winner' : 'text-foreground'}`}>{match.t2.score}</span>
                  </div>
                )}
                {match.status !== "finished" && match.setsHistory.length > 0 && (
                  <div className="text-[10px] text-muted-foreground mt-1 font-semibold tracking-wider text-center absolute -bottom-3 sm:relative sm:bottom-0 sm:mt-0.5">
                    {match.setsHistory.join(", ")}
                  </div>
                )}
              </div>

              <div className={`text-xs sm:text-sm text-left w-full flex justify-start ${match.winner === 2 ? 'text-winner' : 'text-soft'}`}>
                {renderTeamPlayers(2, "left")}
              </div>
            </div>
            
          </div>
          
          <div className="flex items-center justify-center shrink-0 pl-1 sm:border-l border-border/50">
            <button aria-label="Open match" className="p-1.5 sm:p-2 bg-muted/50 text-muted-foreground rounded-full group-hover:bg-muted-strong group-hover:text-foreground transition-colors">
              <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div 
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="bg-card border border-border rounded-3xl p-3 sm:p-4 text-foreground max-w-4xl mx-auto shadow-2xl relative overflow-hidden select-none"
    >
      <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-primary to-info" />
      
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-1 mb-3">
        <div className="flex-1 min-w-0">
          <div className={`flex items-center gap-1.5 font-black uppercase tracking-widest text-xs mb-0.5 ${match.status === "finished" ? "text-muted-foreground" : "text-primary"}`}>
            {match.status === "finished" ? (
              <Trophy className="w-4 h-4" />
            ) : (
              <Activity className="w-4 h-4 animate-pulse" />
            )}
            {match.status === "finished" ? "Match Concluded" : "Live Broadcast"}
          </div>
          <div className="text-muted-foreground text-[10px] sm:text-xs font-bold">
            {match.isFriendly ? "Friendly" : `Tournament • ${match.matchNumber}`} • {match.inferredCategory || match.category} • Best of {match.bestOfSets} ({match.pointsToWin} pts) • Umpire: {match.umpireName}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {match.status !== "finished" && (
            <button
              onClick={() => { setLocation(`/tv/${match.id}`); }}
              className="shrink-0 px-2.5 py-1.5 font-bold text-[10px] sm:text-xs rounded-lg flex items-center gap-1.5 bg-live hover:bg-live/90 text-live-foreground border border-live transition shadow-lg animate-pulse"
              title="Watch Live TV Scoreboard"
            >
              <Tv2 className="w-4 h-4" />
              <span className="font-black">Live TV</span>
            </button>
          )}

        </div>
      </div>

      {match.status === "finished" ? (
        <div className="text-center py-4">
          <Trophy className="w-12 h-12 mx-auto text-winner mb-3 drop-shadow-[0_0_15px_color-mix(in_srgb,var(--winner)_50%,transparent)]" />
          <h2 className="text-2xl font-black mb-1">Match Finished!</h2>
          <p className="text-lg text-soft">
            {match.winner === 1 ? match.t1.p1Name : match.t2.p1Name} Won {match.setsHistory.join(", ")}
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 sm:gap-3">
          <div className="flex flex-row items-stretch justify-center w-full gap-2 sm:gap-4">
            {/* Team 1 */}
            <div className={`flex-1 min-w-0 p-2 sm:p-3 rounded-xl border-2 transition-all flex flex-col justify-between items-center ${match.serverTeam === 1 ? "bg-primary/20 border-primary/50 shadow-[0_0_30px_color-mix(in_srgb,var(--primary)_15%,transparent)]" : "bg-muted/50 border-border-strong/50"}`}>
              <div className="text-center w-full min-h-[3rem] flex flex-col justify-center gap-0.5">
                <div className="relative inline-flex items-center justify-center mx-auto max-w-[80%]">
                  <span className="text-[11px] sm:text-sm font-bold truncate">{match.t1.p1Name}</span>
                  {match.serverTeam === 1 && match.serverPlayerIndex === 0 && <span className="absolute left-full ml-1.5 text-[10px] font-black text-primary bg-primary/10 px-1 py-0.5 rounded shrink-0">S</span>}
                  {match.serverTeam === 2 && match.receiverPlayerIndex === 0 && <span className="absolute left-full ml-1.5 text-[10px] font-black text-warning bg-warning/10 px-1 py-0.5 rounded shrink-0">R</span>}
                </div>
                {match.t1.p2Name && (
                  <div className="relative inline-flex items-center justify-center mx-auto max-w-[80%] mt-0.5">
                    <span className="text-[11px] sm:text-sm font-bold truncate">{match.t1.p2Name}</span>
                    {match.serverTeam === 1 && match.serverPlayerIndex === 1 && <span className="absolute left-full ml-1.5 text-[10px] font-black text-primary bg-primary/10 px-1 py-0.5 rounded shrink-0">S</span>}
                    {match.serverTeam === 2 && match.receiverPlayerIndex === 1 && <span className="absolute left-full ml-1.5 text-[10px] font-black text-warning bg-warning/10 px-1 py-0.5 rounded shrink-0">R</span>}
                  </div>
                )}
              </div>
              
              <div className="flex justify-center mt-1 sm:mt-2">
                <div className={`text-[3rem] sm:text-[4rem] leading-none font-black tracking-tighter tabular-nums drop-shadow-md transition-all duration-300 ${flashT1 ? 'text-primary scale-110 drop-shadow-[0_0_20px_color-mix(in_srgb,var(--primary)_80%,transparent)]' : ''}`}>
                  {match.t1.score}
                </div>
              </div>
            </div>

            {/* VS */}
            <div className="flex flex-col items-center justify-center px-1">
               <div className="text-lg sm:text-xl font-black italic text-muted-foreground">VS</div>
            </div>

            {/* Team 2 */}
            <div className={`flex-1 min-w-0 p-2 sm:p-3 rounded-xl border-2 transition-all flex flex-col justify-between items-center ${match.serverTeam === 2 ? "bg-primary/20 border-primary/50 shadow-[0_0_30px_color-mix(in_srgb,var(--primary)_15%,transparent)]" : "bg-muted/50 border-border-strong/50"}`}>
              <div className="text-center w-full min-h-[3rem] flex flex-col justify-center gap-0.5">
                <div className="relative inline-flex items-center justify-center mx-auto max-w-[80%]">
                  {match.serverTeam === 2 && match.serverPlayerIndex === 0 && <span className="absolute right-full mr-1.5 text-[10px] font-black text-primary bg-primary/10 px-1 py-0.5 rounded shrink-0">S</span>}
                  {match.serverTeam === 1 && match.receiverPlayerIndex === 0 && <span className="absolute right-full mr-1.5 text-[10px] font-black text-warning bg-warning/10 px-1 py-0.5 rounded shrink-0">R</span>}
                  <span className="text-[11px] sm:text-sm font-bold truncate">{match.t2.p1Name}</span>
                </div>
                {match.t2.p2Name && (
                  <div className="relative inline-flex items-center justify-center mx-auto max-w-[80%] mt-0.5">
                    {match.serverTeam === 2 && match.serverPlayerIndex === 1 && <span className="absolute right-full mr-1.5 text-[10px] font-black text-primary bg-primary/10 px-1 py-0.5 rounded shrink-0">S</span>}
                    {match.serverTeam === 1 && match.receiverPlayerIndex === 1 && <span className="absolute right-full mr-1.5 text-[10px] font-black text-warning bg-warning/10 px-1 py-0.5 rounded shrink-0">R</span>}
                    <span className="text-[11px] sm:text-sm font-bold truncate">{match.t2.p2Name}</span>
                  </div>
                )}
              </div>
              
              <div className="flex justify-center mt-1 sm:mt-2">
                <div className={`text-[3rem] sm:text-[4rem] leading-none font-black tracking-tighter tabular-nums drop-shadow-md transition-all duration-300 ${flashT2 ? 'text-primary scale-110 drop-shadow-[0_0_20px_color-mix(in_srgb,var(--primary)_80%,transparent)]' : ''}`}>
                  {match.t2.score}
                </div>
              </div>
            </div>
          </div>
          
          {/* Sets Score Below */}
          <div className="bg-muted/80 px-4 py-1.5 rounded-full border border-border-strong text-xs sm:text-sm font-bold text-soft flex items-center gap-3">
            <span className="text-foreground text-base">{match.t1.games}</span>
            <span className="text-muted-foreground uppercase tracking-widest text-[10px]">Sets Won</span>
            <span className="text-foreground text-base">{match.t2.games}</span>
          </div>
        </div>
      )}

      {/* ── Admin/Umpire controls ── */}
      {(isAdmin || isUmpire) && (
        <div className="mt-3 pt-2 border-t border-border">
          <button 
            onClick={(e) => { e.stopPropagation(); setShowAdminControls(!showAdminControls); }}
            className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-winner mb-2 hover:opacity-80 transition"
          >
            <ShieldCheck className="w-3.5 h-3.5" /> {isAdmin ? "Admin" : "Umpire"} Controls {showAdminControls ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>

          {showAdminControls && (
            <>
              {!showAdminForm ? (
            <div className="grid grid-cols-2 gap-2 w-full">
              {/* Umpire/Admin Takeover Button */}
              <button
                onClick={() => onTakeoverRequest(match)}
                className="flex items-center justify-center gap-1.5 px-2 py-2.5 bg-info/15 hover:bg-info/25 border border-info/40 text-info font-bold text-[11px] sm:text-xs rounded-lg transition"
              >
                <MonitorPlay className="w-4 h-4" /> Open in Umpire
              </button>
              
              <button
                onClick={() => { 
                  const parsed = match.setsHistory.map(s => {
                    const parts = s.split("-");
                    return { t1: parts[0]?.trim() || "", t2: parts[1]?.trim() || "" };
                  });
                  if (parsed.length === 0) parsed.push({ t1: "", t2: "" });
                  setAdminSets(parsed);
                  setShowAdminForm(true); 
                }}
                className="flex items-center justify-center gap-1.5 px-2 py-2.5 bg-primary/15 hover:bg-primary/25 border border-primary/40 text-primary/70 font-bold text-[11px] sm:text-xs rounded-lg transition"
              >
                <Save className="w-4 h-4" /> Final Score
              </button>
              <button
                onClick={() => {
                  if (Capacitor.isNativePlatform()) {
                    // On Capacitor, window.confirm freezes — use direct action with toast undo pattern
                    onKill(match.id);
                    toast.success("Broadcast killed.", { description: "Result not saved." });
                  } else {
                    confirm({ title: "Kill Broadcast", description: "Kill this broadcast? It will be removed without saving a result.", confirmLabel: "Kill Broadcast", confirmVariant: "danger" }).then(ok => {
                      if (ok) onKill(match.id);
                    });
                  }
                }}
                className="flex items-center justify-center gap-1.5 px-2 py-2.5 bg-danger/15 hover:bg-danger/25 border border-danger/40 text-danger font-bold text-[11px] sm:text-xs rounded-lg transition"
              >
                <Trash2 className="w-4 h-4 shrink-0" /> <span className="truncate">Kill Broadcast</span>
              </button>
              <button
                onClick={sendScorePush}
                disabled={sendingPush}
                className="flex items-center justify-center gap-1.5 px-2 py-2.5 bg-winner/15 hover:bg-winner/25 border border-winner/40 text-winner font-bold text-[11px] sm:text-xs rounded-lg transition disabled:opacity-50"
              >
                {sendingPush ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Bell className="w-4 h-4 shrink-0" />}
                <span className="truncate">Push Score</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3 bg-muted/50 rounded-2xl p-4">
              <div>
                <label className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-2">Winner</label>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => setAdminWinner(1)} className={`py-2.5 rounded-xl font-bold text-sm border transition truncate ${adminWinner === 1 ? "bg-primary/20 border-primary text-primary/70" : "bg-card border-border-strong text-muted-foreground"}`}>{t1Label}</button>
                  <button onClick={() => setAdminWinner(2)} className={`py-2.5 rounded-xl font-bold text-sm border transition truncate ${adminWinner === 2 ? "bg-info/20 border-info text-info" : "bg-card border-border-strong text-muted-foreground"}`}>{t2Label}</button>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">Set Scores</label>
                  <button onClick={() => setAdminSets([...adminSets, {t1: "", t2: ""}])} className="text-[10px] font-bold text-primary hover:text-primary/80 bg-primary/10 px-2 py-1 rounded flex items-center gap-1 transition">
                    <Plus className="w-3 h-3" /> Add Set
                  </button>
                </div>
                
                <div className="flex items-center gap-2 px-1 mb-1">
                   <div className="w-10"></div>
                   <div className="flex-1 text-center text-[10px] font-bold text-muted-foreground truncate px-1">{t1Label}</div>
                   <div className="w-4"></div>
                   <div className="flex-1 text-center text-[10px] font-bold text-muted-foreground truncate px-1">{t2Label}</div>
                   {adminSets.length > 1 && <div className="w-8 shrink-0"></div>}
                </div>

                {adminSets.map((set, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-muted-foreground w-10 text-center bg-muted/50 py-2 rounded-lg border border-border-strong/30">S{i+1}</span>
                    <input 
                      type="number" 
                      value={set.t1} 
                      onChange={(e) => {
                        const newSets = [...adminSets];
                        newSets[i].t1 = e.target.value;
                        setAdminSets(newSets);
                      }} 
                      className="flex-1 w-full min-w-0 bg-card border border-border-strong rounded-lg px-2 py-2 text-center text-foreground text-sm outline-none focus:border-primary transition [color-scheme:dark]" 
                    />
                    <span className="text-muted-foreground font-bold">-</span>
                    <input 
                      type="number" 
                      value={set.t2} 
                      onChange={(e) => {
                        const newSets = [...adminSets];
                        newSets[i].t2 = e.target.value;
                        setAdminSets(newSets);
                      }} 
                      className="flex-1 w-full min-w-0 bg-card border border-border-strong rounded-lg px-2 py-2 text-center text-foreground text-sm outline-none focus:border-primary transition [color-scheme:dark]" 
                    />
                    {adminSets.length > 1 ? (
                      <button onClick={() => setAdminSets(adminSets.filter((_, idx) => idx !== i))} className="p-2 text-muted-foreground hover:text-danger hover:bg-danger/10 rounded-lg transition shrink-0">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <div className="w-8 shrink-0"></div>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <button onClick={() => { setShowAdminForm(false); setAdminWinner(null); }} className="flex-1 py-2.5 bg-muted-strong hover:bg-faint text-foreground rounded-xl font-bold text-sm flex items-center justify-center gap-1.5">
                  <X className="w-4 h-4" /> Cancel
                </button>
                <button
                  disabled={isSubmitting}
                  onClick={async () => {
                    if (!adminWinner) { toast.error("Pick a winner"); return; }
                    const validSets = adminSets.filter(s => s.t1.trim() !== "" && s.t2.trim() !== "");
                    if (validSets.length === 0) { toast.error("Enter at least one set score"); return; }
                    
                    const setsStr = validSets.map(s => `${s.t1}-${s.t2}`).join(", ");
                    setIsSubmitting(true);
                    try {
                      await onSubmit(match, adminWinner, setsStr);
                    } finally {
                      setIsSubmitting(false);
                    }
                  }}
                  className="flex-1 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-95 cursor-pointer"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Submit & Save
                </button>
              </div>
            </div>
          )}
            </>
          )}
        </div>
      )}
      
      <div className="mt-4 flex justify-center border-t border-border/50 pt-2">
        <button
          onClick={() => setIsExpanded(false)}
          className="p-1 sm:p-2 text-muted-foreground hover:text-foreground bg-muted/50 hover:bg-muted rounded-full transition shadow-md"
          title="Collapse"
        >
          <ChevronDown className="w-5 h-5 rotate-180" />
        </button>
      </div>
    </div>
  );
}
