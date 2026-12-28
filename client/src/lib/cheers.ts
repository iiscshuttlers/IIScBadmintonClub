/**
 * Live cheers on tournament matches (migration 20261222150000): pure rules
 * for counts, optimistic taps and the server's answers. The server enforces
 * the real limits (live only, one cheer per 3 s, 30 per match); these mirror
 * them so the buttons can say why they're resting.
 */

export type CheerKind = "clap" | "fire";
export type CheerSide = 1 | 2;

export const CHEER_KINDS: readonly { kind: CheerKind; emoji: string; label: string }[] = [
  { kind: "clap", emoji: "👏", label: "Clap" },
  { kind: "fire", emoji: "🔥", label: "Fire" },
];

/** Mirrors c_gap and c_cap in public.cheer_tournament_match. */
export const CHEER_GAP_MS = 3_000;
export const CHEER_CAP = 30;

export interface SideCheers {
  clap: number;
  fire: number;
}

/** Plain object (the query cache is persisted, so no Map). */
export interface MatchCheerCounts {
  side1: SideCheers;
  side2: SideCheers;
}

export const NO_CHEERS: MatchCheerCounts = { side1: { clap: 0, fire: 0 }, side2: { clap: 0, fire: 0 } };

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? Math.floor(x) : 0;
};

/** A tournament_match_cheers row (or the RPC's `counts`) → counts per side. */
export function countsFromRow(row: Record<string, unknown> | null | undefined): MatchCheerCounts {
  if (!row) return NO_CHEERS;
  return {
    side1: { clap: n(row.side1_clap), fire: n(row.side1_fire) },
    side2: { clap: n(row.side2_clap), fire: n(row.side2_fire) },
  };
}

export function sideTotal(c: SideCheers): number {
  return c.clap + c.fire;
}

export function cheerTotal(c: MatchCheerCounts): number {
  return sideTotal(c.side1) + sideTotal(c.side2);
}

/** Counts with one more cheer (the optimistic tap). */
export function addCheer(c: MatchCheerCounts, side: CheerSide, kind: CheerKind): MatchCheerCounts {
  const key = side === 1 ? "side1" : "side2";
  return { ...c, [key]: { ...c[key], [kind]: c[key][kind] + 1 } };
}

/**
 * The higher of two snapshots, per side and kind. Counts only ever grow, so
 * when an RPC answer and a Realtime row race, the larger one is the newer.
 */
export function maxCounts(a: MatchCheerCounts, b: MatchCheerCounts): MatchCheerCounts {
  const side = (x: SideCheers, y: SideCheers): SideCheers => ({
    clap: Math.max(x.clap, y.clap),
    fire: Math.max(x.fire, y.fire),
  });
  return { side1: side(a.side1, b.side1), side2: side(a.side2, b.side2) };
}

/** "999", "1.2k", "12k": short enough for a TV corner. */
export function shortCount(value: number): string {
  if (value < 1000) return String(value);
  if (value < 10_000) return `${(Math.floor(value / 100) / 10).toString()}k`;
  return `${Math.floor(value / 1000)}k`;
}

export type CheerRefusal = "too_fast" | "cap" | "not_live" | "off";

export interface CheerAnswer {
  accepted: boolean;
  reason: CheerRefusal | null;
  remaining: number;
  retryInMs: number;
  counts: MatchCheerCounts;
}

/** The RPC's JSON → a typed answer (unknown shapes count as refused). */
export function parseCheerAnswer(data: unknown): CheerAnswer {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const reason = typeof d.reason === "string" && ["too_fast", "cap", "not_live", "off"].includes(d.reason)
    ? (d.reason as CheerRefusal)
    : null;
  return {
    accepted: d.accepted === true,
    reason: d.accepted === true ? null : reason,
    remaining: n(d.remaining),
    retryInMs: n(d.retry_in),
    counts: countsFromRow(d.counts as Record<string, unknown> | null | undefined),
  };
}

/** What to tell the member after a refused cheer (null: say nothing). */
export function refusalMessage(reason: CheerRefusal | null): string | null {
  switch (reason) {
    case "too_fast":
      return null; // the buttons are already resting; no toast spam
    case "cap":
      return "That's all your cheers for this match. Thanks for the support!";
    case "not_live":
      return "Cheers open while the match is live.";
    case "off":
      return "The organisers have turned cheers off for this tournament.";
    default:
      return null;
  }
}

/** Accessible label for one side's counts ("12 claps and 3 fires"). */
export function cheersLabel(c: SideCheers): string {
  const part = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  return `${part(c.clap, "clap")} and ${part(c.fire, "fire")}`;
}
