import React, { useState, useEffect } from "react";
import { tournamentService } from "@/services/tournamentService";
import { toast } from "sonner";
import { useConfirm } from "@/contexts/ConfirmContext";
import { Loader2, Archive, RotateCcw } from "lucide-react";
import { MatchScoreDisplay } from "@/components/tournament/MatchScoreDisplay";
import { groupByStageDesc } from "@/lib/roundOrder";
import { formatDate } from "@/lib/dates";

interface Tournament {
  id: string;
  name: string;
  status: string;
  archived_at: string | null;
}

interface TournamentMatch {
  id: string;
  category: string;
  match_code: string;
  round: number;
  round_name: string;
  match_number: number;
  winner_side: 1 | 2 | null;
  status: string;
  sets_history: string[] | null;
  team1_label: string | null;
  team2_label: string | null;
}

const cardCls = "bg-card rounded-2xl border border-border p-5 shadow-sm";

export function TournamentArchiveTab({
  tournament,
  isMasterAdmin,
  onArchived,
}: {
  tournament: Tournament;
  isMasterAdmin: boolean;
  onArchived: () => void;
}) {
  const { confirm } = useConfirm();
  const [matches, setMatches] = useState<TournamentMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    tournamentService
      .fetchTournamentMatches(tournament.id)
      .then((data) => {
        setMatches((data as TournamentMatch[]) ?? []);
        setLoading(false);
      })
      .catch((err) => {
        toast.error(err?.message || "Failed to load matches");
        setLoading(false);
      });
  }, [tournament.id]);

  const archive = async () => {
    const ok = await confirm({
      title: "Archive Tournament",
      description: `Archive "${tournament.name}"? It moves to the archive with its results and report. You can bring it back with Restore in the Archived list.`,
      confirmLabel: "Archive",
      confirmVariant: "danger",
    });
    if (!ok) return;
    setArchiving(true);
    try {
      await tournamentService.archiveTournament(tournament.id);
      toast.success("Tournament archived");
      onArchived();
    } catch (error: any) {
      toast.error(error.message || "Failed to archive tournament");
    } finally {
      setArchiving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  const categories = [...new Set(matches.map((m) => m.category))];

  return (
    <div className="space-y-5">
      {tournament.status === "completed" && (
        <div className={cardCls}>
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-black text-foreground">Archive Tournament</h3>
              <p className="text-sm text-muted-foreground mt-1">Freeze all results and make this a historical record. Cannot be undone.</p>
            </div>
            <button
              onClick={archive}
              disabled={archiving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-warning hover:opacity-90 text-warning-foreground font-black transition disabled:opacity-50"
            >
              {archiving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Archive className="w-4 h-4" />}
              Archive
            </button>
          </div>
        </div>
      )}

      {tournament.status === "archived" && (
        <div className="flex flex-col items-center gap-3 py-2">
          <span className="text-xs font-black text-warning uppercase tracking-widest px-3 py-1.5 bg-warning/15 border border-warning/30 rounded-full">
            Archived {formatDate(tournament.archived_at)}
          </span>
          {isMasterAdmin && (
            <button
              onClick={async () => {
                const ok = await confirm({
                  title: "Unarchive Tournament",
                  description: `Unarchive "${tournament.name}"?`,
                  confirmLabel: "Unarchive",
                  confirmVariant: "primary",
                });
                if (!ok) return;
                setArchiving(true);
                try {
                  await tournamentService.updateTournament(tournament.id, { status: "completed", archived_at: null });
                  toast.success("Tournament unarchived");
                  onArchived();
                } catch (error: any) {
                  toast.error(error.message || "Failed to unarchive tournament");
                } finally {
                  setArchiving(false);
                }
              }}
              disabled={archiving}
              className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest font-black px-3 py-1.5 rounded-xl border border-border-strong text-muted-foreground hover:text-soft hover:bg-muted transition disabled:opacity-50"
            >
              {archiving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              Unarchive
            </button>
          )}
        </div>
      )}

      {/* Full fixture list, Final first */}
      {categories.map((cat) => {
        const catMatches = matches
          .filter((m) => m.category === cat)
          .sort((a, b) => a.match_number - b.match_number);
        const stages = groupByStageDesc(catMatches, (m) => m.category);
        return (
          <div key={cat} className={cardCls}>
            <h3 className="font-black text-foreground mb-4">{cat} — Full Fixtures</h3>
            <div className="space-y-4">
              {stages.map(({ stage, items: roundMatches }) => {
                return (
                  <div key={stage.key}>
                    <p className="text-xs font-black uppercase tracking-widest text-soft mb-2">
                      {stage.label}
                    </p>
                    <div className="space-y-2">
                      {roundMatches.map((m) => (
                        <div key={m.id} className="bg-muted/50 rounded-xl p-3">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[11px] font-bold text-muted-foreground">{m.match_code}</span>
                            {m.status !== "completed" && (
                              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                                {m.status.replace(/_/g, " ")}
                              </span>
                            )}
                          </div>
                          <MatchScoreDisplay
                            sets_history={m.sets_history}
                            result_note={(m as { result_note?: string | null }).result_note}
                            team1_label={m.team1_label ?? "TBD"}
                            team2_label={m.team2_label ?? "TBD"}
                            winner_side={m.winner_side}
                            status={m.status}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {!matches.length && (
        <div className={`${cardCls} text-center py-10`}>
          <p className="text-muted-foreground">No matches recorded yet.</p>
        </div>
      )}
    </div>
  );
}
