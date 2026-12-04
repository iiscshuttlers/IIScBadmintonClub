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

type Source =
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

  // Rows, then wire each source match to the slot it feeds.
  const rows: TournamentMatchInsert[] = drafts.map((d) => {
    const side = (s: Source) =>
      s.kind === "entry"
        ? { label: s.participant.displayName, playerId: s.participant.playerId, partnerId: s.participant.partnerId }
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
  drafts.forEach((d) => {
    ([[d.a, 1], [d.b, 2]] as const).forEach(([s, position]) => {
      if (s.kind === "entry") return;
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

const SHORT_STAGE: Record<string, string> = { RD1: "R1", REP: "Rep", PI: "Play-in", QF: "QF", SF: "SF", F: "Final" };

/**
 * Readable form of a slot placeholder that points at another match:
 * "Loser of XD_RD1_09" → "Loser of R1 #9", "Winner of MS_KO32_01" →
 * "Winner of R32 #1", "Winner of MS_QF_02" → "Winner of QF #2". Covers both
 * draw formats (a knockout's early rounds are `MS_R2_03` → "R2 #3"). Anything
 * else comes back unchanged. Display only: path tracing keys on the raw label.
 */
export function friendlySlotLabel(label: string): string {
  return label.replace(
    /^(Winner|Loser) of \S+?_(RD1|REP|PI|KO\d+|R\d+|QF|SF|F)_(\d+)$/,
    (_m, who: string, stage: string, num: string) => {
      const short = SHORT_STAGE[stage] ?? stage.replace(/^KO/, "R");
      return `${who} of ${short} #${Number(num)}`;
    },
  );
}

/** True when a category's matches were generated as a seeded-with-repechage draw. */
export function isRepechageDraw(matches: { match_code?: string | null }[]): boolean {
  return matches.some((m) => /_REP_\d+$/.test(m.match_code ?? ""));
}
