import { sideIds, winningSide, type ResultRow } from "@/lib/matchResult";
import { disciplineOf } from "@/lib/matchView";

export interface TitleCounts {
  overall: number;
  singles: number;
  doubles: number;
  mixed: number;
}

type FinalRow = ResultRow & { round_name?: string | null; match_code?: string | null; category?: string | null };

/** A decided Final (same rule as the champions list: lib/tournaments winnersFromFinals). */
function isFinal(m: FinalRow): boolean {
  return m.round_name === "Final" || !!m.match_code?.includes("_F_");
}

/** Tournament titles a player won, split like the rank lists (singles / doubles / mixed). */
export function titleCounts(matches: readonly FinalRow[], playerId: string): TitleCounts {
  const out: TitleCounts = { overall: 0, singles: 0, doubles: 0, mixed: 0 };
  for (const m of matches) {
    if (!isFinal(m)) continue;
    const side = winningSide(m);
    if (!side || !sideIds(m, side).includes(playerId)) continue;
    out.overall++;
    const d = disciplineOf(m.category, m.match_code);
    if (d === "MS" || d === "WS") out.singles++;
    else if (d === "MD" || d === "WD") out.doubles++;
    else if (d === "XD") out.mixed++;
  }
  return out;
}
