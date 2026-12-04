import { useEffect, useState } from "react";
import { Shuffle } from "lucide-react";
import { tournamentService } from "@/services/tournamentService";
import { isRepechageDraw } from "@/lib/repechageBracket";

const CAT_LABELS: Record<string, string> = {
  MS: "Men's Singles", WS: "Women's Singles", MD: "Men's Doubles",
  WD: "Women's Doubles", XD: "Mixed Doubles", BS: "Boys' Singles",
  GS: "Girls' Singles", BD: "Boys' Doubles", GD: "Girls' Doubles",
};

/**
 * "How this draw works" for players and viewers on the Details tab. Shown
 * only when at least one category was drawn as Seeded + repechage, and names
 * those categories.
 */
export function RepechageExplainer({ tournamentId }: { tournamentId: string }) {
  const [cats, setCats] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    tournamentService.fetchTournamentMatchCodes(tournamentId).then((rows) => {
      if (cancelled) return;
      const byCat = new Map<string, { match_code: string }[]>();
      for (const r of rows) byCat.set(r.category, [...(byCat.get(r.category) ?? []), r]);
      setCats([...byCat.entries()].filter(([, list]) => isRepechageDraw(list)).map(([c]) => c).sort());
    }).catch(() => { /* nothing to explain */ });
    return () => { cancelled = true; };
  }, [tournamentId]);

  if (cats.length === 0) return null;
  return (
    <section className="mb-8 rounded-2xl border border-border bg-card/50 p-4 sm:p-5" aria-labelledby="draw-format-heading">
      <h3 id="draw-format-heading" className="text-base font-black text-foreground flex items-center gap-2 mb-1">
        <span className="p-2 bg-primary/15 rounded-xl"><Shuffle className="w-4 h-4 text-primary" /></span>
        How this draw works
      </h3>
      <p className="text-xs text-muted-foreground mb-3">
        {cats.map((c) => CAT_LABELS[c] ?? c).join(", ")} {cats.length === 1 ? "uses" : "use"} a seeded draw with a second chance.
      </p>
      <ol className="space-y-2 text-sm text-soft list-decimal pl-5">
        <li><span className="font-bold">Round 1</span> — the best seed plays the lowest, the second best the second lowest, and so on. With an odd number of entries the top seed has a bye.</li>
        <li><span className="font-bold">Repechage</span> — everyone who loses in Round 1 gets one more match, paired the same way. Win it and you're back in; lose it and you're out.</li>
        <li><span className="font-bold">Knockout</span> — Round 1 winners and repechage winners play a seeded knockout (with a short play-in first if the numbers don't fit a full draw). From here, one loss and you're out.</li>
      </ol>
      <p className="text-xs text-muted-foreground mt-3">Tap any name in the bracket to follow that player's road through every stage.</p>
    </section>
  );
}
