/**
 * "What this match could do to your rating": an estimate shown on the match
 * page of rated tournaments before and during play.
 *
 * Mirrors the server update that runs when a result is submitted
 * (submit_tournament_match, migration 20261019000006; only for tournaments
 * with counts_for_elo). The admin replay recalculate_tournament_elo
 * (migration 20261121120000) uses the same formula:
 *
 *   pool      = singles / doubles / mixed, from the category (as the SQL:
 *               "Singles" or MS/WS/BS/GS/S, then "Doubles" or MD/WD/BD/GD/D,
 *               else mixed)
 *   side      = the player's pool rating; doubles/mixed = mean of the pair
 *               (a side without a partner is its one player)
 *   expected  = 1 / (1 + 10^((other side - this side) / 400))
 *   change    = round(K * (actual - expected) * T * S * D)
 *   K         = get_k_factor(matches in that pool): k_factor_provisional (40)
 *               below provisional_threshold (10), k_factor_veteran (24) above
 *               veteran_threshold (30), else k_factor_established (32)
 *   T         = elo_config.tournament_multiplier_club (1.3)
 *   S, D      = games played and winning margin (get_set_multiplier,
 *               get_match_dominance); unknown before the match, so 1.0 here.
 *               A three-game or one-sided result moves ratings a little more.
 *   floor     = a rating never drops below 100.
 *
 * Postgres ROUND on numeric rounds halves away from zero, unlike Math.round.
 */

export interface RatingConfig {
  kProvisional: number;
  kEstablished: number;
  kVeteran: number;
  provisionalThreshold: number;
  veteranThreshold: number;
  tournamentMultiplier: number;
}

/** The SQL defaults used when site_data elo_config leaves a value out. */
export const DEFAULT_RATING_CONFIG: RatingConfig = {
  kProvisional: 40,
  kEstablished: 32,
  kVeteran: 24,
  provisionalThreshold: 10,
  veteranThreshold: 30,
  tournamentMultiplier: 1.3,
};

const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/** site_data "elo_config" value → config, with the SQL defaults (COALESCE). */
export function readRatingConfig(raw: unknown): RatingConfig {
  const c = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_RATING_CONFIG;
  return {
    kProvisional: num(c.k_factor_provisional) ?? d.kProvisional,
    kEstablished: num(c.k_factor_established) ?? d.kEstablished,
    kVeteran: num(c.k_factor_veteran) ?? d.kVeteran,
    // ::INTEGER in SQL.
    provisionalThreshold: Math.trunc(num(c.provisional_threshold) ?? d.provisionalThreshold),
    veteranThreshold: Math.trunc(num(c.veteran_threshold) ?? d.veteranThreshold),
    tournamentMultiplier: num(c.tournament_multiplier_club) ?? d.tournamentMultiplier,
  };
}

/** get_k_factor(p_matches, p_config). */
export function kFactor(matchesPlayed: number, cfg: RatingConfig = DEFAULT_RATING_CONFIG): number {
  if (matchesPlayed < cfg.provisionalThreshold) return cfg.kProvisional;
  if (matchesPlayed > cfg.veteranThreshold) return cfg.kVeteran;
  return cfg.kEstablished;
}

export type RatingPool = "singles" | "doubles" | "mixed";

const SINGLES_CODES = ["MS", "WS", "BS", "GS", "S", "SINGLES"];
const DOUBLES_CODES = ["MD", "WD", "BD", "GD", "D", "DOUBLES"];

/** Which rating a category moves (same checks, same order, as submit_tournament_match). */
export function ratingPool(category: string | null | undefined): RatingPool {
  const c = category ?? "";
  if (/singles/i.test(c) || SINGLES_CODES.includes(c)) return "singles";
  if (/doubles/i.test(c) || DOUBLES_CODES.includes(c)) return "doubles";
  return "mixed";
}

/** The players columns the preview reads. */
export interface RatedPlayer {
  id: string;
  singles_elo?: number | null;
  doubles_elo?: number | null;
  mixed_elo?: number | null;
  singles_matches_played?: number | null;
  doubles_matches_played?: number | null;
  mixed_matches_played?: number | null;
}

export const RATED_PLAYER_COLUMNS =
  "id, singles_elo, doubles_elo, mixed_elo, singles_matches_played, doubles_matches_played, mixed_matches_played";

/** A player's rating and matches played in one pool (1200 / 0 when unknown). */
export function poolRating(p: RatedPlayer | null | undefined, pool: RatingPool): { rating: number; matches: number } {
  const rating = pool === "singles" ? p?.singles_elo : pool === "doubles" ? p?.doubles_elo : p?.mixed_elo;
  const matches =
    pool === "singles" ? p?.singles_matches_played : pool === "doubles" ? p?.doubles_matches_played : p?.mixed_matches_played;
  return { rating: rating ?? 1200, matches: matches ?? 0 };
}

/** Postgres ROUND(numeric): halves away from zero. */
export function pgRound(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x));
}

/** One side's players: [main player, partner]. The partner is absent in singles. */
export interface PreviewSideInput {
  playerId: string | null;
  partnerId?: string | null;
}

export interface SidePreview {
  /** Smallest and largest gain across the side's players (equal for one player). */
  win: [number, number];
  /** Smallest and largest drop, as negative numbers. */
  lose: [number, number];
  /** Chance of winning the rating model gives this side, 0..1. */
  expected: number;
}

/**
 * Estimated changes for both sides, or null when the match can't move ratings
 * yet (a side has no player).
 */
export function previewRatingChanges(args: {
  category: string | null | undefined;
  sides: [PreviewSideInput, PreviewSideInput];
  players: RatedPlayer[];
  config?: RatingConfig;
}): [SidePreview, SidePreview] | null {
  const { category, sides } = args;
  if (!sides[0].playerId || !sides[1].playerId) return null;
  const cfg = args.config ?? DEFAULT_RATING_CONFIG;
  const pool = ratingPool(category);
  const byId = new Map(args.players.map((p) => [p.id, p]));
  const get = (id: string | null | undefined) => (id ? byId.get(id) ?? null : null);

  const members = (s: PreviewSideInput) => {
    const main = poolRating(get(s.playerId), pool);
    const partner = pool !== "singles" && s.partnerId ? poolRating(get(s.partnerId), pool) : null;
    if (!partner) return { team: main.rating, players: [main] };
    return { team: (main.rating + partner.rating) / 2, players: [main, partner] };
  };

  const a = members(sides[0]);
  const b = members(sides[1]);
  const expectedA = 1 / (1 + Math.pow(10, (b.team - a.team) / 400));
  const expectedB = 1 / (1 + Math.pow(10, (a.team - b.team) / 400));

  const side = (m: ReturnType<typeof members>, expected: number): SidePreview => {
    const change = (p: { rating: number; matches: number }, actual: number) => {
      const raw = pgRound(kFactor(p.matches, cfg) * (actual - expected) * cfg.tournamentMultiplier);
      return Math.max(100, p.rating + raw) - p.rating;
    };
    const wins = m.players.map((p) => change(p, 1));
    const losses = m.players.map((p) => change(p, 0));
    return {
      win: [Math.min(...wins), Math.max(...wins)],
      lose: [Math.min(...losses), Math.max(...losses)],
      expected,
    };
  };

  return [side(a, expectedA), side(b, expectedB)];
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

/** "+12", or "+10 to +12" when partners would move by different amounts. */
export function formatChange([lo, hi]: [number, number]): string {
  if (lo === hi) return signed(lo);
  // Losses read from the smaller drop: "−8 to −10".
  return lo < 0 && hi <= 0 ? `${signed(hi)} to ${signed(lo)}` : `${signed(lo)} to ${signed(hi)}`;
}

/** "Win: about +12 · Lose: about −9". */
export function previewLine(p: SidePreview): string {
  return `Win: about ${formatChange(p.win)} · Lose: about ${formatChange(p.lose)}`;
}
