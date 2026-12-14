import { useState, useEffect } from "react";
import {
  Trophy,
  Clock,
  ChevronRight,
  Activity,
  CheckCircle2,
  Calendar,
  Users,
} from "lucide-react";
import { InfoModal } from "@/components/InfoModal";
import { useAuth } from "@/contexts/AuthContext";
import { feedService } from "@/services/feedService";
import { MatchPredictionCard } from "@/components/feed/MatchPredictions";

const FORMAT_LABELS: Record<string, string> = {
  MS: "Men's Singles",
  WS: "Women's Singles",
  MD: "Men's Doubles",
  WD: "Women's Doubles",
  XD: "Mixed Doubles",
};

const FORMAT_COLORS: Record<
  string,
  { bg: string; text: string; border: string; dot: string }
> = {
  MS: {
    bg: "bg-cat-ms/10",
    text: "text-cat-ms",
    border: "border-cat-ms/30",
    dot: "bg-cat-ms",
  },
  WS: {
    bg: "bg-cat-ws/10",
    text: "text-cat-ws",
    border: "border-cat-ws/30",
    dot: "bg-cat-ws",
  },
  MD: {
    bg: "bg-primary/30",
    text: "text-primary",
    border: "border-primary/50",
    dot: "bg-primary",
  },
  WD: {
    bg: "bg-cat-wd/10",
    text: "text-cat-wd",
    border: "border-cat-wd/30",
    dot: "bg-cat-wd",
  },
  XD: {
    bg: "bg-cat-xd/10",
    text: "text-cat-xd",
    border: "border-cat-xd/30",
    dot: "bg-cat-xd",
  },
};

const POOL_COLORS: Record<string, string> = {
  Finals:
    "from-warning/10 to-warning/10 border-warning/30",
  "League A":
    "from-info/10 to-info/10 border-info/30",
  "League B":
    "from-primary/30 to-team/10 border-primary/50",
  League:
    "from-card to-muted border-border-strong",
  KO: "from-danger/10 to-danger/10 border-danger/30",
};

interface ScheduleViewProps {
  tournamentData: any;
  dateFilter?: string;
}

export function ScheduleView({ tournamentData, dateFilter }: ScheduleViewProps) {
  const [activeFormat, setActiveFormat] = useState<string>("ALL");
  const { profile } = useAuth();
  const playerName = profile?.full_name ?? null;

  // Polls state
  const [picks, setPicks] = useState<Record<string, 1 | 2>>({});
  const [revealedMatchIds, setRevealedMatchIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!profile?.id) return;
    const loadPicks = async () => {
      try {
        const [p, revealed] = await Promise.all([
          feedService.fetchUserLiveVotes(profile.id),
          feedService.getPollRevealedMatches(),
        ]);
        setPicks(p);
        setRevealedMatchIds(revealed);
      } catch (err) {
        console.error("Failed to load live picks", err);
      }
    };
    loadPicks();
  }, [profile?.id]);

  const handlePick = async (matchId: string, team: 1 | 2) => {
    if (!profile?.id) return;
    
    // Optimistic update
    setPicks(prev => ({ ...prev, [matchId]: team }));

    try {
      await feedService.voteLiveMatch(matchId, profile.id, team);
    } catch (err) {
      console.error("Failed to record vote", err);
    }
  };

  if (!tournamentData) return (
    <div className="py-12 flex flex-col items-center justify-center text-center">
      <div className="w-20 h-20 bg-muted rounded-full flex items-center justify-center mb-6">
        <Calendar className="w-10 h-10 text-muted-foreground" />
      </div>
      <h3 className="text-2xl font-black text-foreground mb-2">
        Schedule Not Yet Available
      </h3>
      <p className="text-muted-foreground max-w-md mx-auto">
        The match schedule will appear here once fixtures have been published. Check back closer to the tournament start date.
      </p>
    </div>
  );

  const allMatches = Object.entries(tournamentData.matches).flatMap(
    ([format, matches]: [string, any]) =>
      (matches as any[]).map((m) => ({ ...m, format })),
  );

  let filtered =
    activeFormat === "ALL"
      ? allMatches
      : allMatches.filter((m) => m.format === activeFormat);

  if (dateFilter) {
    filtered = filtered.filter((m) => m.Date === dateFilter);
  }

  filtered.sort((a, b) => {
    const toMins = (t: string) => {
      if (!t) return 9999;
      const [h, m] = t.split(":").map(Number);
      return h * 60 + m;
    };
    return toMins(a.Time) - toMins(b.Time);
  });

  const byTime: Record<string, any[]> = {};
  filtered.forEach((m) => {
    const key = m.Time || "TBD";
    if (!byTime[key]) byTime[key] = [];
    byTime[key].push(m);
  });

  const getPlayers = (m: any) => {
    const p1Raw = m.Player_1 || m.Players_1 || "TBD";
    const p2Raw = m.Player_2 || m.Players_2 || "TBD";
    const p1List = p1Raw
      .split(/[&/]/)
      .map((s: string) => s.trim())
      .filter(Boolean);
    const p2List = p2Raw
      .split(/[&/]/)
      .map((s: string) => s.trim())
      .filter(Boolean);
    return { p1List, p2List };
  };

  const parseSets = (m: any) => {
    const scoreStr = m.Score_1 || "";
    if (!scoreStr) return [];
    return scoreStr.split(/[, ]+/).map((set: string) => {
      const parts = set.split("-");
      return {
        s1: parts[0] || "0",
        s2: parts[1] || "0",
      };
    });
  };

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-4 py-6 sm:py-8 space-y-6 sm:space-y-6 font-sans text-foreground">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
              Match Schedule
            </h2>
            <InfoModal
              title="TOURNAMENT SCHEDULE"
              items={[
                { badge: "FORMATS", title: "Match Formats", desc: "Use the filter pills below to switch between MS (Men's Singles), MD (Men's Doubles), etc." },
                { badge: "LIVE", title: "Live Updates", desc: "Matches currently being played will glow red and update scores in real-time." }
              ]}
            />
          </div>
          <p className="text-muted-foreground text-sm sm:text-base mt-1 flex items-center gap-2">
            <Calendar size={14} className="sm:w-4 sm:h-4" />
            Tournament Timeline & Live Updates
          </p>
        </div>

        {/* Filter Pills - Scrollable on mobile */}
        <div className="overflow-x-auto pb-2 -mx-3 px-3 sm:mx-0 sm:px-0 scrollbar-hide">
          <div className="bg-muted/80 p-1 rounded-xl flex gap-1 border border-border-strong/50 backdrop-blur-sm w-max sm:w-auto">
            <button
              onClick={() => setActiveFormat("ALL")}
              className={`px-3 sm:px-4 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all duration-200 whitespace-nowrap ${
                activeFormat === "ALL"
                  ? "bg-card text-foreground shadow-sm ring-1 ring-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-card bg-muted/50"
              }`}
            >
              All Events
            </button>
            {Object.entries(FORMAT_LABELS).map(([code, label]) =>
              tournamentData.formats.includes(code) ? (
                <button
                  key={code}
                  onClick={() => setActiveFormat(code)}
                  className={`px-3 sm:px-4 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all duration-200 whitespace-nowrap ${
                    activeFormat === code
                      ? "bg-card text-foreground shadow-sm ring-1 ring-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-card bg-muted/50"
                  }`}
                >
                  {code}
                </button>
              ) : null,
            )}
          </div>
        </div>
      </div>

      {/* Timeline Container */}
      <div className="relative">
        {/* Vertical Timeline Line - Hidden on very small screens, shown from sm up */}
        <div className="absolute left-[23px] sm:left-[31px] md:left-[79px] top-4 bottom-4 w-0.5 bg-gradient-to-b from-muted via-muted to-transparent hidden xs:block" />

        <div className="space-y-6 sm:space-y-10">
          {Object.entries(byTime).map(([time, matches]) => (
            <div
              key={time}
              className="relative flex flex-col xs:flex-row gap-3 sm:gap-4 md:gap-6"
            >
              {/* Time Label */}
              <div className="xs:w-12 sm:w-20 flex-shrink-0 pt-1">
                <div className="sticky top-8 flex items-center xs:justify-end gap-2 sm:gap-3">
                  <span className="text-xs sm:text-sm font-bold text-muted-foreground font-mono bg-muted px-2 py-1 rounded xs:bg-transparent xs:p-0">
                    {time}
                  </span>
                  <div className="hidden xs:block w-3 h-3 sm:w-4 sm:h-4 rounded-full border-[3px] sm:border-4 border-foreground bg-faint shadow-sm z-10" />
                </div>
              </div>

              {/* Match Cards Group */}
              <div className="flex-1 space-y-4">
                {matches.map((m, idx) => {
                  const { p1List, p2List } = getPlayers(m);
                  const isLive = m.Status === "in-progress";
                  const isDone = m.Status === "completed";
                  const checkMatch = (label: string | undefined | null, pName: string | null) => {
                    if (!label || !pName) return false;
                    const l = label.toLowerCase();
                    const p = pName.toLowerCase();
                    if (l.includes(p) || p.includes(l)) return true;
                    const parts = p.split(' ').filter(x => x.length > 2);
                    return parts.length > 0 && parts.some(part => l.includes(part));
                  };
                  
                  const isMyMatch = checkMatch(p1List.join(" "), playerName) || 
                                    checkMatch(p2List.join(" "), playerName) || 
                                    checkMatch(m.Player_1, playerName) || 
                                    checkMatch(m.Player_2, playerName);


                  const p1Won =
                    isDone &&
                    p1List.some((p) =>
                      m.Winner?.includes(p.split("(")[0].trim()),
                    );
                  const p2Won =
                    isDone &&
                    p2List.some((p) =>
                      m.Winner?.includes(p.split("(")[0].trim()),
                    );

                  const formatStyle = FORMAT_COLORS[m.format] || {
                    bg: "bg-muted",
                    text: "text-soft",
                    border: "border-border-strong",
                    dot: "bg-muted-foreground",
                  };
                  const poolGradient =
                    POOL_COLORS[m.Pool] ||
                    POOL_COLORS[m.Round] ||
                    "from-card to-card border-border-strong";

                  const sets = parseSets(m);

                  return (
                    <div
                      key={idx}
                      className={`group relative bg-gradient-to-br ${poolGradient} border rounded-xl sm:rounded-2xl overflow-hidden transition-all duration-300 hover:shadow-lg ${
                        isLive
                          ? "ring-2 ring-live ring-offset-1 shadow-lg shadow-live/20"
                          : isMyMatch
                          ? "ring-2 ring-primary border-primary shadow-lg shadow-primary/30 animate-pulse bg-primary/10"
                          : "shadow-sm"
                      }`}
                    >
                      {isLive && (
                        <div className="absolute top-0 left-0 right-0 h-1 bg-danger animate-pulse" />
                      )}

                      {/* Card Header - More compact on mobile */}
                      <div className="px-3 sm:px-5 py-2 sm:py-3 flex items-center justify-between border-b border-border/5 bg-card/40 backdrop-blur-sm">
                        <div className="flex items-center gap-2 sm:gap-3">
                          <span className="text-[10px] sm:text-[10px] font-bold tracking-widest text-muted-foreground uppercase">
                            {m.Match_ID}
                          </span>
                          <div
                            className={`flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md border ${formatStyle.bg} ${formatStyle.border} ${formatStyle.text} text-[10px] sm:text-[10px] font-black uppercase tracking-wider`}
                          >
                            <div
                              className={`w-1 sm:w-1.5 h-1 sm:h-1.5 rounded-full ${formatStyle.dot}`}
                            />
                            <span className="hidden xs:inline">
                              {FORMAT_LABELS[m.format] || m.format}
                            </span>
                            <span className="xs:hidden">{m.format}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2">
                          <span className="text-[10px] sm:text-[10px] font-bold text-muted-foreground uppercase tracking-tight">
                            {m.Pool || m.Round}
                          </span>
                          {isLive ? (
                            <span className="flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-live text-on-accent text-[10px] sm:text-[10px] font-black animate-pulse">
                              <Activity
                                size={8}
                                className="sm:w-2.5 sm:h-2.5"
                              />{" "}
                              LIVE
                            </span>
                          ) : isDone ? (
                            <span className="flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] sm:text-[10px] font-black">
                              <CheckCircle2
                                size={8}
                                className="sm:w-2.5 sm:h-2.5"
                              />{" "}
                              DONE
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-[10px] sm:text-[10px] font-black">
                              <Clock size={8} className="sm:w-2.5 sm:h-2.5" />{" "}
                              UPCOMING
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Players & Score Section - Redesigned for Mobile */}
                      <div className="px-4 sm:px-6 py-4 sm:py-6">
                        <div className="flex flex-col md:grid md:grid-cols-[1fr_auto_1fr] items-center gap-4 sm:gap-6">
                          {/* Team 1 */}
                          <div
                            className={`w-full flex items-center md:justify-end gap-3 sm:gap-4 ${p1Won ? "md:scale-105 md:origin-right" : ""}`}
                          >
                            <div
                              className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center text-base sm:text-lg font-bold flex-shrink-0 ${p1Won ? "bg-warning/15 text-warning ring-2 ring-warning/30" : "bg-muted text-muted-foreground"}`}
                            >
                              {p1List.length > 1 ? (
                                <Users size={18} className="sm:w-5 sm:h-5" />
                              ) : (
                                p1List[0]?.charAt(0)
                              )}
                            </div>
                            <div className="text-left md:text-right flex-1">
                              {p1List.map((player, pIdx) => (
                                <p
                                  key={pIdx}
                                  className={`text-sm sm:text-base font-bold leading-tight ${p1Won ? "text-foreground" : "text-soft"}`}
                                >
                                  {player}
                                </p>
                              ))}
                              {p1Won && (
                                <span className="text-[10px] sm:text-[10px] font-black text-gold uppercase tracking-widest flex items-center gap-1 md:justify-end pt-0.5">
                                  <Trophy
                                    size={8}
                                    className="sm:w-2.5 sm:h-2.5"
                                  />{" "}
                                  Winner
                                </span>
                              )}
                            </div>
                          </div>

                          {/* VS Separator - Hidden on mobile, shown on md */}
                          <div className="hidden md:flex flex-col items-center justify-center gap-4">
                            <div className="h-10 w-px bg-muted-strong" />
                            <div className="bg-muted px-2 py-1 rounded border border-border">
                              <span className="text-[10px] font-black text-muted-foreground tracking-[0.3em] uppercase">
                                VS
                              </span>
                            </div>
                            <div className="h-10 w-px bg-muted-strong" />
                          </div>

                          {/* Mobile VS Separator - Horizontal line */}
                          <div className="md:hidden w-full flex items-center gap-3">
                            <div className="h-px flex-1 bg-muted" />
                            <span className="text-[10px] font-black text-muted-foreground tracking-[0.2em] uppercase">
                              VS
                            </span>
                            <div className="h-px flex-1 bg-muted" />
                          </div>

                          {/* Team 2 */}
                          <div
                            className={`w-full flex items-center gap-3 sm:gap-4 ${p2Won ? "md:scale-105 md:origin-left" : ""}`}
                          >
                            <div
                              className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center text-base sm:text-lg font-bold flex-shrink-0 ${p2Won ? "bg-warning/15 text-warning ring-2 ring-warning/30" : "bg-muted text-muted-foreground"}`}
                            >
                              {p2List.length > 1 ? (
                                <Users size={18} className="sm:w-5 sm:h-5" />
                              ) : (
                                p2List[0]?.charAt(0)
                              )}
                            </div>
                            <div className="text-left flex-1">
                              {p2List.map((player, pIdx) => (
                                <p
                                  key={pIdx}
                                  className={`text-sm sm:text-base font-bold leading-tight ${p2Won ? "text-foreground" : "text-soft"}`}
                                >
                                  {player}
                                </p>
                              ))}
                              {p2Won && (
                                <span className="text-[10px] sm:text-[10px] font-black text-gold uppercase tracking-widest flex items-center gap-1 pt-0.5">
                                  <Trophy
                                    size={8}
                                    className="sm:w-2.5 sm:h-2.5"
                                  />{" "}
                                  Winner
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Set-based Scoreboard UI - Optimized for Mobile */}
                        {sets.length > 0 && (
                          <div className="mt-6 sm:mt-10 flex flex-wrap justify-center gap-2 sm:gap-3">
                            {sets.map((set, sIdx) => {
                              const s1Num = parseInt(set.s1);
                              const s2Num = parseInt(set.s2);
                              const s1Won = s1Num > s2Num;
                              const s2Won = s2Num > s1Num;

                              return (
                                <div
                                  key={sIdx}
                                  className="flex flex-col items-center gap-1 sm:gap-1.5"
                                >
                                  <span className="text-[10px] sm:text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                                    Set {sIdx + 1}
                                  </span>
                                  <div className="flex items-center bg-card rounded-lg sm:rounded-xl overflow-hidden shadow-md sm:shadow-lg border border-foreground/10">
                                    <div
                                      className={`px-3 sm:px-4 py-1.5 sm:py-2 text-base sm:text-xl font-black font-mono min-w-[40px] sm:min-w-[50px] text-center ${s1Won ? "text-warning bg-card/5" : "text-muted-foreground"}`}
                                    >
                                      {set.s1}
                                    </div>
                                    <div className="w-px h-4 sm:h-6 bg-card/10" />
                                    <div
                                      className={`px-3 sm:px-4 py-1.5 sm:py-2 text-base sm:text-xl font-black font-mono min-w-[40px] sm:min-w-[50px] text-center ${s2Won ? "text-warning bg-card/5" : "text-muted-foreground"}`}
                                    >
                                      {set.s2}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
