import { useMemo } from "react";
import { motion } from "framer-motion";
import { InfoModal } from "@/components/InfoModal";
import { TrendingUp, Trophy, Info } from "lucide-react";

import type { PlayerRow } from "@/types";
import { RatingStory } from "@/components/player-profile/RatingStory";
import { usePlayerMatches } from "@/hooks/usePlayerMatches";
import { useTournamentRankChanges } from "@/hooks/queries/useTournamentRankChanges";
import { rankHistoryFor } from "@/lib/rankChanges";
import { titleCounts } from "@/lib/playerTitles";
import { parseWinLossRecord } from "@/lib/playerUtils";

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

/** The rating behind a rank, under the rank number. */
function RatingLine({ value, className = "text-muted-foreground" }: { value: number | null | undefined; className?: string }) {
  if (value == null) return null;
  return <span className={`mt-1 text-xs font-bold tabular-nums ${className}`}>Rating {Math.round(value)}</span>;
}

/** Career W–L and titles for one list, under the rating (BWF player-page style). */
function CardExtras({ record, titles, className = "text-muted-foreground" }: { record: unknown; titles: number; className?: string }) {
  const { wins, losses } = parseWinLossRecord(record);
  if (wins + losses === 0 && titles === 0) return null;
  return (
    <span className={`mt-1 flex flex-wrap items-center gap-x-2 text-xs font-bold tabular-nums ${className}`}>
      {wins + losses > 0 && <span>W–L {wins}–{losses}</span>}
      {titles > 0 && (
        <span className="inline-flex items-center gap-1">
          <Trophy className="w-3 h-3" aria-hidden />
          {titles} {titles === 1 ? "title" : "titles"}
        </span>
      )}
    </span>
  );
}

interface ProfileRankingTabProps {
  player: PlayerRow;
  authSession: any;
  liveMatches: any[];
  HeadToHeadWidget: any;
  Badges: any;
  id: string;
  eloRank?: any;
  eloHistoryData?: any[];
}

export function ProfileRankingTab({
  player,
  authSession,
  liveMatches,
  HeadToHeadWidget,
  Badges,
  id,
  eloRank,
  eloHistoryData = [],
}: ProfileRankingTabProps) {

  // Titles from the player's tournament finals; rank history per tournament.
  const { matches: tournamentMatches } = usePlayerMatches(player.id);
  const titles = useMemo(() => titleCounts(tournamentMatches as any[], player.id), [tournamentMatches, player.id]);
  const { data: rankRows } = useTournamentRankChanges("overall");
  const history = useMemo(() => rankHistoryFor(rankRows ?? [], player.id), [rankRows, player.id]);

  const genderPrefix = eloRank?.targetGender === "female" ? "W" : (eloRank?.targetGender === "male" ? "M" : "");
  const singlesLabel = genderPrefix ? `${genderPrefix}S Rank` : "Singles Rank";
  const doublesLabel = genderPrefix ? `${genderPrefix}D Rank` : "Doubles Rank";

  return (
    <motion.section variants={itemVariants} className="space-y-6 md:space-y-6">
      {authSession?.user?.id && player.id && authSession.user.id !== player.id && (
        <HeadToHeadWidget
          currentUserId={authSession.user.id}
          targetUserId={player.id}
          targetUserName={player.full_name || ""}
          matches={liveMatches.filter((m) => m.status === "confirmed" || m.status === "completed")}
        />
      )}

      <Badges
        matches={liveMatches.filter((m) => m.status === "confirmed")}
        playerId={id}
      />

      {/* Format Rankings */}
      <div className="flex flex-wrap gap-3 md:gap-4">
        <div className="flex-1 min-w-[140px] bg-gradient-to-br from-gold to-secondary rounded-2xl p-4 flex flex-col shadow-lg shadow-gold/20 on-fill relative overflow-hidden">
          <div className="absolute -right-4 -top-4 opacity-20">
            <Trophy className="w-20 h-20" />
          </div>
          <span className="text-[10px] font-black uppercase tracking-widest text-foreground/80 mb-1 relative z-10">Overall Rank</span>
          <span className="text-3xl font-black relative z-10">{eloRank?.overall ? `#${eloRank.overall}` : "N/A"}</span>
          <RatingLine value={player.elo_rating} className="text-foreground/80 relative z-10" />
          <CardExtras record={player.win_loss_record} titles={titles.overall} className="text-foreground/80 relative z-10" />
        </div>

        <div className="flex-1 min-w-[140px] bg-muted/50 rounded-2xl p-4 flex flex-col border border-border-strong/50">
          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">{singlesLabel}</span>
          <span className="text-2xl font-black text-foreground">{eloRank?.singles ? `#${eloRank.singles}` : "N/A"}</span>
          <RatingLine value={player.singles_elo} />
          <CardExtras record={player.singles_record} titles={titles.singles} />
        </div>

        <div className="flex-1 min-w-[140px] bg-muted/50 rounded-2xl p-4 flex flex-col border border-border-strong/50">
          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">{doublesLabel}</span>
          <span className="text-2xl font-black text-foreground">{eloRank?.doubles ? `#${eloRank.doubles}` : "N/A"}</span>
          <RatingLine value={player.doubles_elo} />
          <CardExtras record={player.doubles_record} titles={titles.doubles} />
        </div>

        <div className="flex-1 min-w-[140px] bg-muted/50 rounded-2xl p-4 flex flex-col border border-border-strong/50">
          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">Mixed Rank</span>
          <span className="text-2xl font-black text-foreground">{eloRank?.mixed ? `#${eloRank.mixed}` : "N/A"}</span>
          <RatingLine value={player.mixed_elo} />
          <CardExtras record={player.mixed_record} titles={titles.mixed} />
        </div>
      </div>

      {history.length > 0 && (
        <section aria-labelledby="rank-history-heading" className="rounded-2xl border border-border-strong/50 bg-muted/50 p-4">
          <h3 id="rank-history-heading" className="text-sm font-black mb-3">Club rank after each tournament</h3>
          <ol className="flex flex-wrap items-center gap-2">
            {history.map((h, i) => (
              <li key={h.tournamentId} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden className="text-muted-foreground">→</span>}
                <span className="rounded-xl bg-card/60 px-3 py-2 text-sm">
                  <span className="block max-w-[11rem] truncate text-[11px] font-bold text-muted-foreground">{h.tournamentName}</span>
                  <span className="font-black tabular-nums">{h.rank ? `#${h.rank}` : "Unranked"}</span>
                  {h.change ? (
                    <span className={`ml-1.5 text-xs font-black tabular-nums ${h.change > 0 ? "text-success" : "text-danger"}`}>
                      <span aria-hidden>{h.change > 0 ? `▲${h.change}` : `▼${-h.change}`}</span>
                      <span className="sr-only">{h.change > 0 ? `up ${h.change}` : `down ${-h.change}`}</span>
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <RatingStory
        logs={eloHistoryData as any}
        current={{ singles: player.singles_elo ?? null, doubles: player.doubles_elo ?? null, mixed: player.mixed_elo ?? null }}
      />

      {(!authSession?.user?.id || player.id === authSession.user.id) &&
        eloHistoryData.length <= 1 &&
        liveMatches.length < 5 && (
          <div className="bg-foreground/5 shadow-sm dark:shadow-none rounded-2xl p-6 border border-foreground/8 text-center">
            <Trophy className="w-12 h-12 text-foreground/10 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-foreground/60">
              Not Enough Data
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Play more matches to unlock ranking analytics.
            </p>
          </div>
        )}
    </motion.section>
  );
}
