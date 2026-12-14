import type { HistoryStep } from "@/hooks/useHistoryStep";
import {
  Loader2,
  Swords,
  ChevronRight,
  ChevronDown,
  Trophy,
  Bell,
  Flag,
  Eye,
  CheckCircle2,
} from "lucide-react";
import { getCourtColor, cn } from "@/lib/utils";
import { formatTime } from "@/lib/dates";
import {
  categoryProgress,
  courtPillLabel,
  hasByeSide,
  type UmpireNav,
} from "../umpireTournamentLogic";
import { courtKey } from "@/lib/matchView";
import { isByeLabel } from "@/lib/umpire/umpireStateLogic";
import { friendlySlotLabel } from "@/lib/slotLabel";
import type { TournamentMatchForUmpire } from "./types";
import { CAT_LABELS, CAT_COLORS, DEFAULT_COLORS } from "./constants";

/** Current tournament name; opens a picker when more than one is active. */
export function TournamentPicker({
  currentTournament,
  availableTournaments,
  showTournamentPicker,
  setShowTournamentPicker,
  switchTournament,
  selectedTournamentId,
}: {
  currentTournament: { id: string; name: string };
  availableTournaments: { id: string; name: string }[];
  showTournamentPicker: boolean;
  setShowTournamentPicker: React.Dispatch<React.SetStateAction<boolean>>;
  switchTournament: (id: string) => void;
  selectedTournamentId: string | null;
}) {
  return (
    <div className="relative">
      <button
        onClick={() => availableTournaments.length > 1 && setShowTournamentPicker(!showTournamentPicker)}
        className={cn(
          "flex items-center gap-2 w-full px-3 py-2 rounded-xl bg-muted border border-border-strong text-left",
          availableTournaments.length > 1 && "hover:border-primary/50 cursor-pointer"
        )}
      >
        <Trophy className="w-4 h-4 text-gold shrink-0" />
        <span className="text-xs font-black text-foreground truncate flex-1">{currentTournament.name}</span>
        {availableTournaments.length > 1 && (
          <ChevronDown className={cn("w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform", showTournamentPicker && "rotate-180")} />
        )}
      </button>
      {showTournamentPicker && availableTournaments.length > 1 && (
        <>
        <div className="fixed inset-0 z-40" onClick={() => setShowTournamentPicker(false)} />
        <div className="absolute z-50 mt-1 w-full bg-card border border-border-strong rounded-xl shadow-2xl overflow-hidden">
          {availableTournaments.map(t => (
            <button
              key={t.id}
              onClick={() => switchTournament(t.id)}
              className={cn(
                "w-full px-3 py-2.5 text-left text-xs font-bold transition hover:bg-muted flex items-center gap-2",
                t.id === selectedTournamentId ? "text-primary bg-primary/10" : "text-soft"
              )}
            >
              <Trophy className="w-3.5 h-3.5 text-gold shrink-0" />
              {t.name}
            </button>
          ))}
        </div>
        </>
      )}
    </div>
  );
}

/** Team ties whose lineups or reveal still need an official. */
export function PendingTiesPanel({
  pendingTies,
  setActiveTieForConsole,
}: {
  pendingTies: any[];
  setActiveTieForConsole: React.Dispatch<React.SetStateAction<{ tie: any; tournament: any } | null>>;
}) {
  return (
    <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-warning/10 via-muted to-muted/80 border border-warning/30 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Flag className="w-4 h-4 text-warning" />
          <h3 className="text-sm font-black text-warning uppercase tracking-wider">
            Team Ties Requiring Umpire Attention ({pendingTies.length})
          </h3>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {pendingTies.map((tie) => {
          const bothLocked = tie.lineup_locked_a && tie.lineup_locked_b;
          const revealed = tie.lineup_revealed;

          return (
            <div 
              key={tie.id} 
              className="p-3 rounded-xl bg-card/90 border border-border-strong/80 flex items-center justify-between gap-3 text-xs"
            >
              <div>
                <div className="font-bold text-foreground flex items-center gap-1.5">
                  <span className="font-mono text-primary">{tie.tie_code}</span>
                  <span>{tie.team_a?.short_name || 'Team A'} vs {tie.team_b?.short_name || 'Team B'}</span>
                </div>
                <div className="flex items-center gap-1.5 mt-1">
                  <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                    bothLocked ? 'bg-success/20 text-success border border-success/40' : 'bg-danger/20 text-danger border border-danger/40'
                  }`}>
                    {bothLocked ? 'Lineups Ready' : 'Lineups Incomplete'}
                  </span>
                  {bothLocked && !revealed && (
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-warning/20 text-warning border border-warning/40 animate-pulse">
                      Awaiting Reveal
                    </span>
                  )}
                </div>
              </div>

              <button
                onClick={() => setActiveTieForConsole({ tie, tournament: tie.tournament })}
                className="px-2.5 py-1.5 rounded-lg bg-warning/20 hover:bg-warning/30 text-warning border border-warning/30 font-bold text-xs flex items-center gap-1 transition"
              >
                <Eye className="w-3.5 h-3.5" />
                Arbiter Desk
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type UpcomingStatus = "ALL" | "upcoming" | "live" | "completed";

/** Search box and the status / format / court pills above the match queue. */
export function UpcomingFilterBar({
  upcomingSearch,
  setUpcomingSearch,
  statusCounts,
  upcomingStatus,
  setUpcomingStatus,
  categories,
  upcomingFormat,
  setUpcomingFormat,
  availableCourts,
  upcomingCourt,
  setUpcomingCourt,
}: {
  upcomingSearch: string;
  setUpcomingSearch: React.Dispatch<React.SetStateAction<string>>;
  statusCounts: Record<UpcomingStatus, number>;
  upcomingStatus: UpcomingStatus;
  setUpcomingStatus: React.Dispatch<React.SetStateAction<UpcomingStatus>>;
  categories: string[];
  upcomingFormat: string;
  setUpcomingFormat: React.Dispatch<React.SetStateAction<string>>;
  availableCourts: string[];
  upcomingCourt: string;
  setUpcomingCourt: React.Dispatch<React.SetStateAction<string>>;
}) {
  return (
    <>
      {/* Search */}
      <input
        type="text"
        placeholder="Search player, match #..."
        value={upcomingSearch}
        onChange={e => setUpcomingSearch(e.target.value)}
        className="w-full bg-muted border border-border-strong text-xs text-foreground rounded-lg px-3 py-2 focus:outline-none focus:border-primary"
      />

      {/* Status pills */}
      <div className="flex gap-1.5 overflow-x-auto hide-scrollbar">
        {(["ALL", "upcoming", "live", "completed"] as const).map(s => {
          const label = s === "ALL" ? "All" : s === "upcoming" ? "Upcoming" : s === "live" ? "Live" : "Done";
          const count = statusCounts[s];
          return (
            <button
              key={s}
              onClick={() => setUpcomingStatus(s)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[10px] font-black whitespace-nowrap transition-all border",
                upcomingStatus === s
                  ? s === "live" ? "bg-warning text-warning-foreground border-warning" : "bg-primary text-primary-foreground border-primary"
                  : "bg-muted/80 text-muted-foreground border-border-strong/60 hover:text-soft"
              )}
            >
              {label} {count > 0 && <span className="opacity-70">({count})</span>}
            </button>
          );
        })}
      </div>

      {/* Format pills */}
      <div className="flex gap-1.5 overflow-x-auto hide-scrollbar">
        {["ALL", ...categories].map(f => (
          <button
            key={f}
            onClick={() => setUpcomingFormat(f)}
            className={cn(
              "px-2.5 py-1 rounded-lg text-[10px] font-black whitespace-nowrap transition-all border",
              upcomingFormat === f
                ? `${(CAT_COLORS[f] ?? {}).active || "bg-primary text-primary-foreground border-primary"}`
                : "bg-muted/80 text-muted-foreground border-border-strong/60 hover:text-soft"
            )}
          >
            {f === "ALL" ? "All" : f}
          </button>
        ))}
      </div>

      {/* Court pills */}
      {availableCourts.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto hide-scrollbar">
          <button
            onClick={() => setUpcomingCourt("ALL")}
            className={cn(
              "px-2.5 py-1 rounded-lg text-[10px] font-black whitespace-nowrap transition-all border",
              upcomingCourt === "ALL"
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-muted/80 text-muted-foreground border-border-strong/60 hover:text-soft"
            )}
          >
            All Courts
          </button>
          {availableCourts.map(c => (
            <button
              key={c}
              onClick={() => setUpcomingCourt(c)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[10px] font-black whitespace-nowrap transition-all border",
                upcomingCourt === c
                  ? "bg-info text-info-foreground border-info"
                  : "bg-muted/80 text-muted-foreground border-border-strong/60 hover:text-soft"
              )}
            >
              {courtPillLabel(c)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Match count plus the filtered queue; tapping a playable match opens its details. */
export function UpcomingMatchList({
  upcomingScheduled,
  lastSelectedRef,
  goTo,
  nav,
  handleNotify,
  notifyingId,
  myUserId,
}: {
  upcomingScheduled: TournamentMatchForUmpire[];
  lastSelectedRef: React.MutableRefObject<TournamentMatchForUmpire | null>;
  goTo: HistoryStep<UmpireNav>["go"];
  nav: UmpireNav;
  handleNotify: (e: React.MouseEvent, matchId: string) => Promise<void>;
  notifyingId: string | null;
  /** Matches assigned to this official (umpired_by) get a "Yours" badge. */
  myUserId?: string | null;
}) {
  return (
    <>
      {/* Match count */}
      <div className="flex items-center gap-2">
        <Swords className="w-3.5 h-3.5 text-muted-foreground" />
        <span className="text-[10px] font-bold text-muted-foreground">{upcomingScheduled.length} match{upcomingScheduled.length !== 1 ? "es" : ""}</span>
      </div>
      
      {upcomingScheduled.length === 0 ? (
        <div className="p-4 rounded-2xl border border-border-strong bg-muted/50 text-center text-muted-foreground text-sm">
          No scheduled matches match your filters.
        </div>
      ) : (
        <div className="space-y-1.5">
          {upcomingScheduled.map((m) => {
            const isBye = hasByeSide(m);
            const noPlayers = !isBye && (!m.team1_label || !m.team2_label);
            const isLive = m.status === "in_progress";
            const isDone = m.status === "completed" || m.status === "walkover";

            return (
            <div
              key={m.id}
              role="button"
              tabIndex={0}
              onClick={() => { if (!noPlayers && !isDone) { lastSelectedRef.current = m; goTo({ step: "confirm", category: nav.category, matchId: m.id }); } }}
              className={cn(
                "relative w-full p-3 rounded-xl border text-left transition-all duration-200 group",
                isDone
                  ? "bg-muted/30 border-border/40"
                  : noPlayers
                    ? "bg-muted/40 border-border/50 opacity-50 cursor-not-allowed"
                    : isLive
                      ? "bg-warning/10 border-warning/40 hover:border-warning cursor-pointer"
                      : "bg-muted/60 border-border-strong/60 hover:border-primary/50 cursor-pointer"
              )}
            >
              <div className="flex items-center gap-2">
                {/* Left: category + match code */}
                <span className="text-[10px] font-black text-muted-foreground uppercase bg-background/50 px-1.5 py-0.5 rounded border border-border shrink-0">
                  {m.category} {m.match_code}
                </span>

                {isLive && (
                  <span className="text-[10px] font-black text-warning flex items-center gap-1 shrink-0">
                    <div className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />LIVE
                  </span>
                )}
                {isDone && (
                  <span className="text-[10px] font-black text-muted-foreground bg-muted px-1.5 py-0.5 rounded border border-border-strong shrink-0">DONE</span>
                )}
                {!isDone && !!myUserId && m.umpired_by === myUserId && (
                  <span className="text-[10px] font-black text-primary bg-primary/10 px-1.5 py-0.5 rounded border border-primary/30 shrink-0">YOURS</span>
                )}

                {/* Right: court + time + notify */}
                <div className="ml-auto flex items-center gap-1.5 shrink-0">
                  {courtKey(m.court_number) && (
                    <span className={cn("text-[10px] font-bold", getCourtColor(m.court_number!))}>{courtPillLabel(courtKey(m.court_number)!)}</span>
                  )}
                  {m.scheduled_at && (
                    <span className="text-[10px] text-muted-foreground">
                      {formatTime(m.scheduled_at)}
                    </span>
                  )}
                  {!noPlayers && !isDone && m.scheduled_at && (
                    <button
                      onClick={(e) => handleNotify(e, m.id)}
                      disabled={notifyingId === m.id}
                      className={cn("p-0.5 z-10", m.reminder_sent ? "text-success" : "text-primary")}
                      title={m.reminder_sent ? "Notified — tap to resend" : "Send Reminder"}
                    >
                      {notifyingId === m.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Bell className={cn("w-3 h-3", m.reminder_sent && "fill-current")} />}
                    </button>
                  )}
                </div>
              </div>

              {/* Players row */}
              {(() => {
                const t1Won = m.winner_side === 1 || isByeLabel(m.team2_label);
                const t2Won = m.winner_side === 2 || isByeLabel(m.team1_label);
                return (
                  <div className="flex items-center justify-between gap-2 mt-1.5">
                    <span className={cn("font-bold text-xs truncate flex-1", t1Won ? "text-success" : t2Won ? "text-muted-foreground line-through decoration-soft" : "text-foreground")}>
                      {t1Won && <CheckCircle2 className="w-3 h-3 inline mr-0.5 -mt-0.5" />}{friendlySlotLabel(m.team1_label ?? "TBD")}
                    </span>
                    <span className="text-[10px] font-black text-danger shrink-0">vs</span>
                    <span className={cn("font-bold text-xs truncate flex-1 text-right", t2Won ? "text-success" : t1Won ? "text-muted-foreground line-through decoration-soft" : "text-foreground")}>
                      {friendlySlotLabel(m.team2_label ?? "TBD")}{t2Won && <CheckCircle2 className="w-3 h-3 inline ml-0.5 -mt-0.5" />}
                    </span>
                  </div>
                );
              })()}

              {noPlayers && (
                <p className="text-[10px] text-muted-foreground text-center mt-1 italic">Waiting for previous round</p>
              )}
            </div>
          );
        })}
      </div>
      )}
    </>
  );
}

/** The "Select Format" header and one card per category with its progress. */
export function FormatPicker({
  categories,
  allMatches,
  goTo,
}: {
  categories: string[];
  allMatches: TournamentMatchForUmpire[];
  goTo: HistoryStep<UmpireNav>["go"];
}) {
  return (
    <>
      <div className="flex items-center gap-2 mt-4">
        <Trophy className="w-5 h-5 text-gold" />
        <h3 className="text-sm font-black text-foreground">Select Format</h3>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {categories.map((cat) => {
          const colors = CAT_COLORS[cat] ?? DEFAULT_COLORS;
          const { upcoming, inProgress, done, allDone } = categoryProgress(allMatches, cat);

          return (
            <button
              key={cat}
              onClick={() => goTo({ step: "match", category: cat, matchId: null })}
              className="flex items-center gap-4 p-4 rounded-2xl bg-muted border border-border-strong hover:border-primary hover:bg-muted-strong transition-all group text-left"
            >
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-black text-lg ${colors.active} shrink-0`}>
                {cat}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-black text-foreground">{CAT_LABELS[cat] ?? cat}</p>
                <p className="text-sm text-muted-foreground">
                  {(() => {
                    if (allDone) {
                      return <span className="text-success font-bold flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 inline" /> All {done} matches completed</span>;
                    }
                    const parts: React.ReactNode[] = [];
                    if (upcoming > 0) parts.push(<span key="u">{upcoming} upcoming</span>);
                    if (inProgress > 0) parts.push(<span key="l" className="text-warning font-bold">{inProgress} live</span>);
                    if (done > 0) parts.push(<span key="d" className="text-muted-foreground">{done} done</span>);
                    if (parts.length === 0) return <span>No matches</span>;
                    return parts.reduce<React.ReactNode[]>((acc, part, i) => i === 0 ? [part] : [...acc, <span key={`s${i}`} className="mx-1 text-muted-foreground">·</span>, part], []);
                  })()}
                </p>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
            </button>
          );
        })}
      </div>
    </>
  );
}
