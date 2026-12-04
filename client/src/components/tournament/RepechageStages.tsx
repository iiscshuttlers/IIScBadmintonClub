import { useMemo, useState } from "react";
import { ChevronDown, Trophy } from "lucide-react";
import { matchOutcome } from "@/lib/matchView";
import { seedForSide, type PublishedSeeds } from "@/lib/seeding";
import { friendlySlotLabel } from "@/lib/slotLabel";
import { isPlaceholderLabel } from "./bracketLayout";
import { cn, getCourtColor } from "@/lib/utils";
import type { BracketMatch } from "./BracketVisual";

/** What each early stage means, for players and viewers who've never seen the format. */
const STAGE_NOTES: Record<string, string> = {
  "Round 1": "Winners go through to the knockout. Losers get a second chance in the repechage.",
  Repechage: "Round 1 losers only. Winners rejoin the knockout; losers are out.",
  "Play-in": "Evens the knockout out to a full draw. The top slots skip this round.",
};

/**
 * The stages of a seeded-with-repechage draw that come before the knockout
 * (Round 1, Repechage, Play-in), as match lists: they don't halve like a tree,
 * so the bracket picture shows only the knockout and these sit above it.
 * Finished stages start collapsed.
 */
export function RepechageStages({
  matches,
  seeds,
  onPlayerClick,
}: {
  matches: BracketMatch[];
  seeds?: PublishedSeeds | null;
  /** Tapping a real name (not a "Winner of …" slot) opens that player's roadmap. */
  onPlayerClick?: (name: string) => void;
}) {
  const stages = useMemo(() => {
    const byRound = new Map<number, BracketMatch[]>();
    for (const m of matches) byRound.set(m.round, [...(byRound.get(m.round) ?? []), m]);
    return [...byRound.entries()]
      .sort(([a], [b]) => a - b)
      .map(([round, list]) => {
        const sorted = [...list].sort((a, b) => a.match_number - b.match_number);
        return {
          round,
          name: sorted[0]?.round_name ?? `Round ${round}`,
          matches: sorted,
          done: sorted.filter((m) => matchOutcome(m).decided).length,
        };
      });
  }, [matches]);

  const [open, setOpen] = useState<Record<number, boolean>>(() =>
    Object.fromEntries(stages.map((s) => [s.round, s.done < s.matches.length])),
  );

  return (
    <div className="space-y-3">
      {stages.map((s) => {
        const isOpen = open[s.round] ?? true;
        return (
          <section key={s.round} className="rounded-2xl border border-border bg-card">
            <button
              type="button"
              onClick={() => setOpen((p) => ({ ...p, [s.round]: !isOpen }))}
              aria-expanded={isOpen}
              className="w-full flex items-start justify-between gap-3 px-4 py-3 text-left"
            >
              <div className="min-w-0">
                <h3 className="text-sm font-black text-foreground">{s.name}</h3>
                {STAGE_NOTES[s.name] && (
                  <p className="text-xs text-muted-foreground mt-0.5">{STAGE_NOTES[s.name]}</p>
                )}
              </div>
              <span className="flex items-center gap-2 shrink-0 text-xs font-bold text-muted-foreground tabular-nums">
                {s.done}/{s.matches.length} played
                <ChevronDown size={16} className={cn("transition-transform", isOpen && "rotate-180")} />
              </span>
            </button>
            {isOpen && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 px-4 pb-4">
                {s.matches.map((m) => (
                  <StageMatchCard key={m.id} match={m} seeds={seeds} onPlayerClick={onPlayerClick} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function StageMatchCard({
  match: m,
  seeds,
  onPlayerClick,
}: {
  match: BracketMatch;
  seeds?: PublishedSeeds | null;
  onPlayerClick?: (name: string) => void;
}) {
  const outcome = matchOutcome(m);
  const sides = [
    { label: m.team1_label ?? "TBD", won: outcome.t1Won, seed: seedForSide(seeds, [m.player1_id, m.player3_id], m.team1_label) },
    { label: m.team2_label ?? "TBD", won: outcome.t2Won, seed: seedForSide(seeds, [m.player2_id, m.player4_id], m.team2_label) },
  ];
  const isLive = outcome.state === "live";

  return (
    <div className={cn("rounded-xl border bg-background overflow-hidden", isLive ? "border-live" : "border-border")}>
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border text-[10px] font-black uppercase tracking-widest text-muted-foreground">
        <span>#{m.match_number}</span>
        <span className="flex items-center gap-1.5">
          {m.court_number && !outcome.decided && (
            <span className={cn("px-1.5 py-0.5 rounded-md bg-muted", getCourtColor(m.court_number))}>
              {String(m.court_number).toUpperCase().startsWith("C") ? String(m.court_number).toUpperCase() : `C${m.court_number}`}
            </span>
          )}
          <span className={isLive ? "text-live" : undefined}>
            {outcome.decided || isLive || outcome.state === "cancelled" ? outcome.statusLabel : "Upcoming"}
          </span>
        </span>
      </div>
      {sides.map((side, i) => {
        const clickable = !!onPlayerClick && !isPlaceholderLabel(side.label);
        return (
        <div
          key={i}
          role={clickable ? "button" : undefined}
          tabIndex={clickable ? 0 : undefined}
          onClick={clickable ? () => onPlayerClick!(side.label) : undefined}
          onKeyDown={clickable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPlayerClick!(side.label); } } : undefined}
          aria-label={clickable ? `Show ${side.label}'s road through the draw` : undefined}
          className={cn(
            "flex items-center gap-2 px-3 py-2",
            i === 0 && "border-b border-border",
            side.won && "bg-gold/10",
            clickable && "cursor-pointer hover:bg-muted/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
          )}
        >
          <span
            className={cn(
              "flex-1 min-w-0 truncate text-xs font-bold",
              side.won ? "text-gold" : outcome.decided ? "text-muted-foreground" : "text-foreground",
            )}
            title={friendlySlotLabel(side.label)}
          >
            {friendlySlotLabel(side.label)}
          </span>
          {side.seed != null && (
            <span className="shrink-0 text-[10px] font-black text-primary tabular-nums" title={`Seed ${side.seed}`}>
              [{side.seed}]
            </span>
          )}
          {side.won && <Trophy size={11} className="text-gold shrink-0" />}
          {outcome.games.length > 0 && (
            <span className="flex gap-1.5 shrink-0 font-mono text-xs tabular-nums">
              {outcome.games.map((g, gi) => {
                const mine = i === 0 ? g.side1 : g.side2;
                const theirs = i === 0 ? g.side2 : g.side1;
                return (
                  <span key={gi} className={mine > theirs ? "font-black text-foreground" : "text-muted-foreground"}>
                    {mine}
                  </span>
                );
              })}
            </span>
          )}
        </div>
        );
      })}
    </div>
  );
}
