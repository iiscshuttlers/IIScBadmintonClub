/**
 * "Seeded with repechage" draw: a seeded Round 1, a second chance for the
 * Round 1 losers, then a seeded knockout.
 *
 *  1. Round 1 — best remaining seed v worst (2 v N, 3 v N-1, …). With an odd
 *     number of entries the top seed has a bye and counts as a Round 1 winner.
 *  2. Repechage — only Round 1 losers play, paired the same way (loser of the
 *     first Round 1 match v loser of the last one, …). With an odd number of
 *     losers the loser of the last Round 1 match (the closest-seeded match, so
 *     the best-placed loser) goes straight into the knockout.
 *  3. Knockout — Round 1 winners, then the repechage survivors, take the
 *     knockout slots in that order (slot 1 = top seed or winner of the first
 *     Round 1 match). When that count isn't a power of two, the lowest slots
 *     play a play-in round first and the top slots get a bye past it. The
 *     knockout itself is a standard seeded draw: slots 1 and 2 can only meet in
 *     the final.
 *
 * Every link is a plain match row with `advances_to_match` (winner) and
 * `advances_to_match_loser` (loser), which the database already follows when a
 * result is entered, so no new server logic is needed.
 *
 * Mirrors the organisers' spreadsheet for the 2026 Staff Tournament; the test
 * checks the generated draw against all three of its sheets.
 */
import type { BracketParticipant, TournamentMatchInsert } from "./bracketGenerator";

export const REPECHAGE_MIN_ENTRIES = 4;

/** Match codes of the stages before the knockout: `XD_RD1_01`, `XD_REP_01`, `XD_PI_01`. */
const STAGE_RD1 = "RD1";
const STAGE_REP = "REP";
const STAGE_PI = "PI";

export const REPECHAGE_STAGE_NAMES = {
  round1: "Round 1",
  repechage: "Repechage",
  playIn: "Play-in",
} as const;

export interface RepechagePlan {
  entries: number;
  round1Matches: number;
  /** Top seed skips Round 1 (odd number of entries). */
  round1Bye: boolean;
  repechageMatches: number;
  /** Loser of the last Round 1 match skips the repechage (odd number of losers). */
  repechageBye: boolean;
  /** Round 1 winners + repechage survivors. */
  knockoutEntrants: number;
  /** Largest power of two that fits the knockout entrants. */
  mainDraw: number;
  playInMatches: number;
  /** Matches without the optional 3rd place playoff. */
  totalMatches: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

function largestPow2AtMost(n: number): number {
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}

function roundName(slots: number): string {
  if (slots === 2) return "Final";
  if (slots === 4) return "Semifinal";
  if (slots === 8) return "Quarterfinal";
  return `Round of ${slots}`;
}

function koLabel(slots: number): string {
  if (slots === 2) return "F";
  if (slots === 4) return "SF";
  if (slots === 8) return "QF";
  return `KO${slots}`;
}

/** Position → slot for a standard seeded draw of `size` (1 8 4 5 2 7 3 6 for 8). */
export function standardDrawOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** Shape of the draw for `n` entries, or null when `n` is too small. */
export function planRepechage(n: number): RepechagePlan | null {
  if (!Number.isFinite(n) || n < REPECHAGE_MIN_ENTRIES) return null;
  const round1Bye = n % 2 === 1;
  const round1Matches = Math.floor(n / 2);
  const winners = round1Matches + (round1Bye ? 1 : 0);
  const losers = round1Matches;
  const repechageBye = losers % 2 === 1;
  const repechageMatches = Math.floor(losers / 2);
  const survivors = repechageMatches + (repechageBye ? 1 : 0);
  const knockoutEntrants = winners + survivors;
  const mainDraw = largestPow2AtMost(knockoutEntrants);
  const playInMatches = knockoutEntrants - mainDraw;
  return {
    entries: n,
    round1Matches,
    round1Bye,
    repechageMatches,
    repechageBye,
    knockoutEntrants,
    mainDraw,
    playInMatches,
    totalMatches: round1Matches + repechageMatches + playInMatches + (mainDraw - 1),
  };
}

/**
 * A padding entry the organisers add to keep the draw's shape ("BYE",
 * "Buffer Player"): it never plays. Real (linked) players never count.
 */
export function isByeEntry(p: Pick<BracketParticipant, "displayName" | "playerId">): boolean {
  return !p.playerId && /^(bye|buffer(\s+player)?)$/i.test(p.displayName.trim());
}

type Source =
  | { kind: "bye" }
  | { kind: "entry"; participant: BracketParticipant }
  | { kind: "winner"; code: string }
  | { kind: "loser"; code: string };

interface DraftMatch {
  code: string;
  round: number;
  roundName: string;
  matchNumber: number;
  a: Source;
  b: Source;
}

/**
 * Builds every match of a seeded-with-repechage draw. Participants are ordered
 * by seed (ties keep their given order). Returns [] when there are fewer than
 * REPECHAGE_MIN_ENTRIES participants.
 */
export function generateRepechageBracket(
  participants: BracketParticipant[],
  category: string,
  tournamentId: string,
  hasThirdPlace = false,
): TournamentMatchInsert[] {
  const plan = planRepechage(participants.length);
  if (!plan) return [];

  const seeded = participants
    .map((p, i) => ({ p, i }))
    .sort((x, y) => x.p.seed - y.p.seed || (x.p.originalIndex ?? x.i) - (y.p.originalIndex ?? y.i))
    .map((x) => x.p);
  const n = seeded.length;

  const code = (stage: string, i: number) => `${category}_${stage}_${pad(i)}`;
  const drafts: DraftMatch[] = [];
  let round = 1;

  // 1. Round 1
  const offset = plan.round1Bye ? 1 : 0;
  for (let i = 1; i <= plan.round1Matches; i++) {
    drafts.push({
      code: code(STAGE_RD1, i), round, roundName: REPECHAGE_STAGE_NAMES.round1, matchNumber: i,
      a: { kind: "entry", participant: seeded[offset + i - 1] },
      b: { kind: "entry", participant: seeded[n - i] },
    });
  }
  round++;

  // 2. Repechage (Round 1 losers only)
  const pairedLosers = plan.round1Matches - (plan.repechageBye ? 1 : 0);
  for (let i = 1; i <= plan.repechageMatches; i++) {
    drafts.push({
      code: code(STAGE_REP, i), round, roundName: REPECHAGE_STAGE_NAMES.repechage, matchNumber: i,
      a: { kind: "loser", code: code(STAGE_RD1, i) },
      b: { kind: "loser", code: code(STAGE_RD1, pairedLosers + 1 - i) },
    });
  }
  round++;

  // Knockout slots, in order of entry.
  const slots: Source[] = [];
  if (plan.round1Bye) slots.push({ kind: "entry", participant: seeded[0] });
  for (let i = 1; i <= plan.round1Matches; i++) slots.push({ kind: "winner", code: code(STAGE_RD1, i) });
  if (plan.repechageBye) slots.push({ kind: "loser", code: code(STAGE_RD1, plan.round1Matches) });
  for (let i = 1; i <= plan.repechageMatches; i++) slots.push({ kind: "winner", code: code(STAGE_REP, i) });

  // 3a. Play-in: the lowest slots play down to a power of two.
  const E = plan.knockoutEntrants;
  const P = plan.mainDraw;
  const byes = P - plan.playInMatches;
  if (plan.playInMatches > 0) {
    for (let j = 1; j <= plan.playInMatches; j++) {
      drafts.push({
        code: code(STAGE_PI, j), round, roundName: REPECHAGE_STAGE_NAMES.playIn, matchNumber: j,
        a: slots[byes + j - 1],
        b: slots[E - j],
      });
    }
    round++;
  }
  const main: Source[] = [];
  for (let s = 1; s <= P; s++) {
    main.push(s <= byes ? slots[s - 1] : { kind: "winner", code: code(STAGE_PI, s - byes) });
  }

  // 3b. Main knockout
  const order = standardDrawOrder(P);
  let previous: string[] = [];
  for (let size = P; size >= 2; size /= 2) {
    const current: string[] = [];
    for (let m = 0; m < size / 2; m++) {
      const c = code(koLabel(size), m + 1);
      const a: Source = size === P ? main[order[2 * m] - 1] : { kind: "winner", code: previous[2 * m] };
      const b: Source = size === P ? main[order[2 * m + 1] - 1] : { kind: "winner", code: previous[2 * m + 1] };
      drafts.push({ code: c, round, roundName: roundName(size), matchNumber: m + 1, a, b });
      current.push(c);
    }
    previous = current;
    round++;
  }

  if (hasThirdPlace && P >= 4) {
    const sfRound = round - 2;
    drafts.push({
      code: `${category}_3RD_01`, round: sfRound, roundName: "3rd Place Playoff", matchNumber: 99,
      a: { kind: "loser", code: code("SF", 1) },
      b: { kind: "loser", code: code("SF", 2) },
    });
  }

  // Bye entries: a match against one is never played. Its other side takes
  // the winner's place and the bye takes the loser's, all the way through,
  // so the draw keeps the shape the organisers padded it to.
  const resolved = new Map<string, { winner: Source; loser: Source }>();
  const resolve = (src: Source): Source => {
    if (src.kind === "entry") return isByeEntry(src.participant) ? { kind: "bye" } : src;
    if (src.kind === "bye") return src;
    const r = resolved.get(src.code);
    return r ? (src.kind === "winner" ? r.winner : r.loser) : src;
  };
  const played: DraftMatch[] = [];
  for (const d of drafts) {
    const a = resolve(d.a);
    const b = resolve(d.b);
    if (a.kind === "bye" || b.kind === "bye") {
      const other = a.kind === "bye" ? b : a;
      resolved.set(d.code, { winner: other, loser: { kind: "bye" } });
      continue;
    }
    played.push({ ...d, a, b });
  }

  // Rows, then wire each source match to the slot it feeds.
  const rows: TournamentMatchInsert[] = played.map((d) => {
    const side = (s: Source) =>
      s.kind === "entry"
        ? { label: s.participant.displayName, playerId: s.participant.playerId, partnerId: s.participant.partnerId }
        : s.kind === "bye"
          ? { label: "BYE", playerId: null, partnerId: null } // unreachable: bye matches are dropped
          : { label: `${s.kind === "winner" ? "Winner" : "Loser"} of ${s.code}`, playerId: null, partnerId: null };
    const a = side(d.a);
    const b = side(d.b);
    return {
      tournament_id: tournamentId,
      category,
      match_code: d.code,
      round: d.round,
      round_name: d.roundName,
      match_number: d.matchNumber,
      player1_id: a.playerId,
      player3_id: a.partnerId,
      team1_label: a.label,
      player2_id: b.playerId,
      player4_id: b.partnerId,
      team2_label: b.label,
      advances_to_match: null,
      advances_to_position: null,
      advances_to_match_loser: null,
      advances_to_position_loser: null,
    };
  });
  const byCode = new Map(rows.map((r) => [r.match_code, r]));
  played.forEach((d) => {
    ([[d.a, 1], [d.b, 2]] as const).forEach(([s, position]) => {
      if (s.kind === "entry" || s.kind === "bye") return;
      const from = byCode.get(s.code);
      if (!from) return;
      if (s.kind === "winner") {
        from.advances_to_match = d.code;
        from.advances_to_position = position;
      } else {
        from.advances_to_match_loser = d.code;
        from.advances_to_position_loser = position;
      }
    });
  });
  return rows;
}

/** True for a repechage draw's matches before the knockout (Round 1, Repechage, Play-in). */
export function isRepechageEarlyStage(m: { match_code?: string | null }): boolean {
  return /_(RD1|REP|PI)_\d+$/.test(m.match_code ?? "");
}

export { friendlySlotLabel } from "./slotLabel";

/** True when a category's matches were generated as a seeded-with-repechage draw. */
export function isRepechageDraw(matches: { match_code?: string | null }[]): boolean {
  return matches.some((m) => /_REP_\d+$/.test(m.match_code ?? ""));
}

export interface StageRule {
  round: number;
  round_name: string;
  points_to_win: number;
  best_of_sets: number;
  golden_point: number;
}

const EARLY_RULE = { points_to_win: 30, best_of_sets: 1, golden_point: 30 };
const LATE_RULE = { points_to_win: 15, best_of_sets: 3, golden_point: 21 };
const FINAL_RULE = { points_to_win: 21, best_of_sets: 3, golden_point: 30 };

/**
 * Starting scoring rule per round of a repechage draw, as the Staff
 * Tournament sheets set it: one game to 30 (golden point) until the
 * quarterfinals, then 15 × best of 3 (cap 21), and 21 × best of 3 for the
 * final. The 3rd place playoff shares the semifinal's round, so its rule.
 */
export function defaultRepechageStageRules(rows: Pick<TournamentMatchInsert, "round" | "round_name" | "match_number">[]): StageRule[] {
  const byRound = new Map<number, string>();
  for (const r of rows) {
    if (r.match_number >= 99) continue; // 3rd place: name the round by its semifinal
    if (!byRound.has(r.round)) byRound.set(r.round, r.round_name);
  }
  return [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, round_name]) => {
      const vals =
        round_name === "Final" ? FINAL_RULE :
        round_name === "Quarterfinal" || round_name === "Semifinal" ? LATE_RULE :
        EARLY_RULE;
      return { round, round_name, ...vals };
    });
}
