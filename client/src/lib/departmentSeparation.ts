/**
 * "Keep players from the same department apart in round 1" for knockout
 * draws.
 *
 * Runs after the generator has placed everyone (seeds by the usual snake
 * order). Only round-1 matches with an entry on both sides are touched, and
 * only unseeded entries move: an unseeded entry is swapped with an unseeded
 * entry of another round-1 match when that lowers the number of round-1
 * matches whose two sides share a department. Swaps try the nearest matches
 * first, so the draw changes as little as possible. When a clash can't be
 * avoided (say, half the entries are from one department) it stays.
 *
 * Doubles: a pair's departments are both partners' departments, so two pairs
 * clash when any player on one side shares a department with any on the other.
 *
 * Swapping two round-1 entries is safe for the generated rows: an entry that
 * plays in round 1 against another entry appears in no other row (the next
 * round refers to "Winner of …").
 */

/** Values that aren't a department (no clash is counted for them). */
const NOT_A_DEPARTMENT = new Set(["", "other", "others", "guest", "external", "ext", "n/a", "na", "none", "-", "iisc"]);

/** One comparable key per department ("Department of X" = "X"), or null. */
export function departmentKey(raw: string | null | undefined): string | null {
  const k = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^(the )?department of /, "")
    .replace(/&/g, "and");
  return NOT_A_DEPARTMENT.has(k) ? null : k;
}

export interface SeparationEntry {
  /** Departments of everyone on this side, raw (normalised here). */
  departments: Array<string | null | undefined>;
  /** Seeds stay where the seeding put them. */
  movable: boolean;
}

function keys(e: SeparationEntry): string[] {
  return e.departments.map(departmentKey).filter((k): k is string => !!k);
}

/** True when the two sides share a department. */
export function sameDepartment(a: SeparationEntry, b: SeparationEntry): boolean {
  const ka = keys(a);
  if (ka.length === 0) return false;
  const kb = new Set(keys(b));
  return ka.some((k) => kb.has(k));
}

export function countClashes<T extends SeparationEntry>(pairs: Array<[T, T]>): number {
  return pairs.reduce((n, [a, b]) => n + (sameDepartment(a, b) ? 1 : 0), 0);
}

/**
 * Pairings with fewer same-department matches. Returns new arrays; the input
 * is not changed. Deterministic: the same draw always gives the same result.
 */
export function separatePairs<T extends SeparationEntry>(pairs: Array<[T, T]>): Array<[T, T]> {
  const out = pairs.map(([a, b]) => [a, b] as [T, T]);
  const clash = (i: number) => (sameDepartment(out[i][0], out[i][1]) ? 1 : 0);
  // Each accepted swap lowers the total, so this ends; the cap is a guard.
  for (let guard = 0; guard <= out.length * 2; guard++) {
    let improved = false;
    for (let i = 0; i < out.length; i++) {
      if (!clash(i)) continue;
      const order = out
        .map((_, j) => j)
        .filter((j) => j !== i)
        .sort((x, y) => Math.abs(x - i) - Math.abs(y - i) || x - y);
      search: for (const s of [1, 0] as const) {
        if (!out[i][s].movable) continue;
        for (const j of order) {
          for (const t of [1, 0] as const) {
            if (!out[j][t].movable) continue;
            const before = clash(i) + clash(j);
            [out[i][s], out[j][t]] = [out[j][t], out[i][s]];
            if (clash(i) + clash(j) < before) {
              improved = true;
              break search;
            }
            [out[i][s], out[j][t]] = [out[j][t], out[i][s]];
          }
        }
      }
    }
    if (!improved) break;
  }
  return out;
}

// ── Generated bracket rows ──────────────────────────────────────────────────

/** The fields of a generated tournament_matches row this step reads and writes. */
export interface DrawRowLike {
  round: number;
  player1_id: string | null;
  player3_id: string | null;
  team1_label: string;
  player2_id: string | null;
  player4_id: string | null;
  team2_label: string;
}

export interface DrawSide {
  playerId: string | null;
  partnerId: string | null;
  label: string;
}

const PLACEHOLDER = /^(bye|tbd)$|^(winner|loser) of /i;

const isEntrySide = (s: DrawSide) => !PLACEHOLDER.test(s.label.trim()) && (!!s.playerId || !!s.label.trim());

export interface SeparationResult<R> {
  rows: R[];
  /** Round-1 matches whose sides share a department, before and after. */
  clashesBefore: number;
  clashesAfter: number;
}

/**
 * Applies the separation to generated knockout rows. `describe` gives each
 * round-1 side's departments and whether it is seeded (null = leave it out).
 */
export function separateRoundOne<R extends DrawRowLike>(
  rows: R[],
  describe: (side: DrawSide) => { departments: Array<string | null | undefined>; seeded: boolean } | null,
): SeparationResult<R> {
  type Slot = SeparationEntry & { side: DrawSide };
  const firstRound = rows.reduce((m, r) => Math.min(m, r.round), Number.POSITIVE_INFINITY);
  const idx: number[] = [];
  const pairs: Array<[Slot, Slot]> = [];
  rows.forEach((r, i) => {
    if (r.round !== firstRound) return;
    const s1: DrawSide = { playerId: r.player1_id, partnerId: r.player3_id, label: r.team1_label };
    const s2: DrawSide = { playerId: r.player2_id, partnerId: r.player4_id, label: r.team2_label };
    if (!isEntrySide(s1) || !isEntrySide(s2)) return;
    const d1 = describe(s1);
    const d2 = describe(s2);
    pairs.push([
      { side: s1, departments: d1?.departments ?? [], movable: !!d1 && !d1.seeded },
      { side: s2, departments: d2?.departments ?? [], movable: !!d2 && !d2.seeded },
    ]);
    idx.push(i);
  });

  const clashesBefore = countClashes(pairs);
  if (clashesBefore === 0) return { rows, clashesBefore, clashesAfter: 0 };
  const moved = separatePairs(pairs);
  const out = rows.slice();
  moved.forEach(([a, b], k) => {
    const i = idx[k];
    out[i] = {
      ...rows[i],
      player1_id: a.side.playerId,
      player3_id: a.side.partnerId,
      team1_label: a.side.label,
      player2_id: b.side.playerId,
      player4_id: b.side.partnerId,
      team2_label: b.side.label,
    };
  });
  return { rows: out, clashesBefore, clashesAfter: countClashes(moved) };
}
