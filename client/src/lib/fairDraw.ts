/**
 * Draws anyone can check.
 *
 * A random draw is: a list of entries in a fixed order, plus a draw number the
 * server makes AFTER it has logged that list (start_random_draw, migration
 * 20261222120000_checkable_draws.sql), giving a shuffled order. The shuffle is
 * fully deterministic: the same list and the same number give the same order
 * on every browser and in the tests, so anybody can re-run a logged draw and
 * see whether the saved order matches.
 *
 * Algorithm "fairdraw-v1":
 *   1. The draw number n (a whole number, 0 <= n < 2^48) is split into two
 *      32-bit words: lo = n mod 2^32 and hi = floor(n / 2^32).
 *   2. Those words start sfc32, a small well-known 32-bit generator, with the
 *      state (lo, hi, 0x9e3779b9, 0x243f6a88); its first 15 outputs are skipped.
 *   3. Fisher-Yates from the end: for i = length-1 down to 1, pick j in 0..i
 *      (rejection sampling, so no number is favoured) and swap items i and j.
 * Only 32-bit integer arithmetic is used, which every JavaScript engine does
 * the same way.
 *
 * Which entries move: everyone except the published seeds (lib/seeding.ts
 * publishedSeedCount) and bye fillers ("BYE", "Buffer Player"). The movers
 * swap among the draw positions (seed numbers) they already hold.
 */
import { publishedSeedCount } from "@/lib/seeding";
import { isByeLabel } from "@/lib/slotLabel";

export const FAIR_DRAW_ALGORITHM = "fairdraw-v1";

/** Draw numbers are below 2^48, so they are exact in JSON and in JavaScript. */
export const DRAW_NUMBER_LIMIT = 2 ** 48;

const TWO_32 = 2 ** 32;

/** A draw number as stored (number or numeric string), or null when it isn't one. */
export function parseDrawNumber(value: unknown): number | null {
  const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n >= DRAW_NUMBER_LIMIT) return null;
  return n;
}

/** sfc32: returns the next unsigned 32-bit number each call. */
function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a |= 0;
    b |= 0;
    c |= 0;
    d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
}

/** The generator for one draw number (unsigned 32-bit outputs). */
export function drawRandom(drawNumber: number): () => number {
  const n = parseDrawNumber(drawNumber);
  if (n == null) throw new Error("A draw number is a whole number from 0 to 2^48 - 1.");
  const lo = n % TWO_32;
  const hi = Math.floor(n / TWO_32);
  const next = sfc32(lo, hi, 0x9e3779b9, 0x243f6a88);
  for (let i = 0; i < 15; i++) next();
  return next;
}

/** A whole number in 0..k-1 with every value equally likely. */
export function randomIndex(next: () => number, k: number): number {
  if (!Number.isInteger(k) || k < 1 || k > TWO_32) throw new Error("randomIndex needs 1 <= k <= 2^32");
  const limit = TWO_32 - (TWO_32 % k);
  let x = next();
  while (x >= limit) x = next();
  return x % k;
}

/** The list in drawn order. The input is not changed. */
export function fairShuffle<T>(items: readonly T[], drawNumber: number): T[] {
  const next = drawRandom(drawNumber);
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomIndex(next, i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// ── Which entries are drawn ───────────────────────────────────────────────

export interface DrawEntryInput {
  id: string;
  seed: number | null | undefined;
  displayName: string | null | undefined;
  playerId: string | null | undefined;
  createdAt?: string | null;
}

export type RandomDrawProblem = "too_few" | "seeds_missing" | "seeds_repeated";

export interface RandomDrawPlan {
  /** Published seeds that keep their place. */
  fixedSeeds: number;
  /** The entries drawn by lot, in their current seed order (the list the server logs). */
  movable: { id: string; name: string }[];
  /** The draw positions (seed numbers) the drawn entries fill, lowest first. */
  positions: number[];
  /** Why the draw can't run yet, or null. */
  problem: RandomDrawProblem | null;
}

const isFiller = (e: DrawEntryInput) => !e.playerId && isByeLabel(e.displayName);

/** Twin of the checks in start_random_draw (migration 20261222120000). */
export function planRandomDraw(entries: readonly DrawEntryInput[]): RandomDrawPlan {
  const fixedSeeds = publishedSeedCount(entries.length);
  const isFixed = (e: DrawEntryInput) => e.seed != null && e.seed >= 1 && e.seed <= fixedSeeds;
  const movers = entries
    .filter((e) => !isFixed(e) && !isFiller(e))
    .slice()
    .sort(
      (a, b) =>
        (a.seed ?? Number.MAX_SAFE_INTEGER) - (b.seed ?? Number.MAX_SAFE_INTEGER) ||
        (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
        a.id.localeCompare(b.id),
    );
  const seeds = entries.map((e) => e.seed).filter((s): s is number => s != null);
  let problem: RandomDrawProblem | null = null;
  if (movers.length < 2) problem = "too_few";
  else if (movers.some((e) => e.seed == null)) problem = "seeds_missing";
  else if (new Set(seeds).size !== seeds.length) problem = "seeds_repeated";
  return {
    fixedSeeds,
    movable: movers.map((e) => ({ id: e.id, name: (e.displayName ?? "").trim() || "Entry" })),
    positions: movers.map((e) => e.seed).filter((s): s is number => s != null).sort((a, b) => a - b),
    problem,
  };
}

/** New seed for each drawn entry: the i-th in drawn order takes the i-th position. */
export function seedsForOrder(order: readonly string[], positions: readonly number[]): Record<string, number> {
  if (order.length !== positions.length) throw new Error("Each drawn entry needs one position.");
  return Object.fromEntries(order.map((id, i) => [id, positions[i]]));
}

// ── Checking a logged draw ────────────────────────────────────────────────

/** One row of tournament_draw_records as the client reads it. */
export interface DrawRecord {
  id: string;
  tournament_id: string;
  category: string;
  attempt: number;
  algorithm: string;
  draw_number: number | string;
  entries: { id: string; name: string }[];
  positions: number[];
  fixed_seeds: number;
  result: string[] | null;
  created_by_name: string | null;
  created_at: string;
  saved_at: string | null;
}

export type DrawCheck =
  | { kind: "match"; recomputed: string[] }
  | { kind: "mismatch"; recomputed: string[]; firstDifference: number }
  | { kind: "not_saved"; recomputed: string[] }
  | { kind: "cannot_check"; reason: string };

/** Re-runs a logged draw from its inputs and compares it with the order that was saved. */
export function checkDrawRecord(record: Pick<DrawRecord, "algorithm" | "draw_number" | "entries" | "result">): DrawCheck {
  if (record.algorithm !== FAIR_DRAW_ALGORITHM) return { kind: "cannot_check", reason: `Unknown method "${record.algorithm}".` };
  const n = parseDrawNumber(record.draw_number);
  if (n == null) return { kind: "cannot_check", reason: "The draw number is missing." };
  const entries = Array.isArray(record.entries) ? record.entries : [];
  const recomputed = fairShuffle(entries.map((e) => e.id), n);
  if (!Array.isArray(record.result)) return { kind: "not_saved", recomputed };
  if (sameOrder(recomputed, record.result)) return { kind: "match", recomputed };
  const len = Math.max(recomputed.length, record.result.length);
  let firstDifference = 0;
  while (firstDifference < len && recomputed[firstDifference] === record.result[firstDifference]) firstDifference++;
  return { kind: "mismatch", recomputed, firstDifference };
}

/**
 * Whether today's seeds still follow a saved draw: each drawn entry still
 * exists and still holds the position the draw gave it. "changed" covers
 * entries added or removed, seeds edited by hand, or a later draw.
 */
export function seedsFollowDraw(
  record: Pick<DrawRecord, "result" | "positions">,
  current: readonly { id: string; seed: number | null }[],
): "follows" | "changed" | "not_saved" {
  if (!Array.isArray(record.result)) return "not_saved";
  if (record.result.length !== record.positions.length) return "changed";
  const seedOf = new Map(current.map((p) => [p.id, p.seed]));
  return record.result.every((id, i) => seedOf.get(id) === record.positions[i]) ? "follows" : "changed";
}

/** "drawn once", "drawn 2 times". */
export function drawCountText(attempts: number): string {
  return attempts === 1 ? "drawn once" : `drawn ${attempts} times`;
}

/** Records grouped by category (categories A-Z, attempts oldest first). */
export function groupDrawRecords(records: readonly DrawRecord[]): { category: string; records: DrawRecord[] }[] {
  const by = new Map<string, DrawRecord[]>();
  for (const r of records) by.set(r.category, [...(by.get(r.category) ?? []), r]);
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, list]) => ({ category, records: list.slice().sort((a, b) => a.attempt - b.attempt) }));
}
