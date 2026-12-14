/**
 * Prize ceremony: who gets which medal in each category, the order they are
 * revealed on the venue screen, and the certificates to print. Pure; used by
 * pages/PrizeCeremonyPage.tsx.
 *
 * Medals per category (individual events only; team ties have no category
 * final in tournament_matches):
 *   gold    the final's winner
 *   silver  the final's loser
 *   bronze  the 3rd-place match winner when the draw has one, else both
 *           semi-final losers (byes and empty slots never get a medal)
 * The final is the match named Final (or coded _F_), else the last match that
 * feeds nothing, as in season_standings (migration 20261215180000).
 */
import { DISCIPLINES } from "@/lib/tournamentRoutes";
import { DISCIPLINE_LABELS } from "@/lib/matchView";
import { isPlaceholderLabel } from "@/lib/slotLabel";
import type { Placement } from "@/lib/certificate";

export interface CeremonyMatch {
  id?: string;
  category: string | null;
  match_code: string | null;
  round: number | null;
  round_name: string | null;
  match_number?: number | null;
  status: string | null;
  winner_side: number | null;
  team1_label: string | null;
  team2_label: string | null;
  advances_to_match?: string | null;
  advances_to_match_loser?: string | null;
  tie_id?: string | null;
}

export type MedalTier = "bronze" | "silver" | "gold";

export interface CategoryPodium {
  category: string;
  /** "Men's Singles" for MS; other names as they are. */
  label: string;
  gold: string | null;
  silver: string | null;
  bronze: string[];
}

const THIRD_NAME = /3rd|third|bronze/i;
const THIRD_CODE = /(^|_)3RD(_|$)/i;
const FINAL_NAME = /^\s*(grand\s+)?finals?\s*$/i;
const FINAL_CODE = /_F_\d+$/i;
const SEMI_NAME = /semi/i;

function isThird(m: CeremonyMatch): boolean {
  return THIRD_NAME.test(m.round_name ?? "") || THIRD_CODE.test(m.match_code ?? "");
}

function isDecided(m: CeremonyMatch): boolean {
  return ["completed", "walkover"].includes((m.status ?? "").toLowerCase()) && (m.winner_side === 1 || m.winner_side === 2);
}

function realName(label: string | null | undefined): string | null {
  const t = (label ?? "").trim();
  return t && !isPlaceholderLabel(t) ? t : null;
}

function sideName(m: CeremonyMatch, side: 1 | 2): string | null {
  return realName(side === 1 ? m.team1_label : m.team2_label);
}

const winnerName = (m: CeremonyMatch) => sideName(m, m.winner_side as 1 | 2);
const loserName = (m: CeremonyMatch) => sideName(m, m.winner_side === 1 ? 2 : 1);

function latest(a: CeremonyMatch, b: CeremonyMatch): number {
  return (b.round ?? 0) - (a.round ?? 0) || (b.match_number ?? 0) - (a.match_number ?? 0);
}

/** The category's final, played or not; null when the draw has none. */
export function findFinal(matches: readonly CeremonyMatch[]): CeremonyMatch | null {
  const candidates = matches.filter((m) => !isThird(m));
  const named = candidates.filter((m) => FINAL_NAME.test(m.round_name ?? "") || FINAL_CODE.test(m.match_code ?? ""));
  if (named.length) return [...named].sort(latest)[0];
  const terminal = candidates.filter((m) => !m.advances_to_match && !m.advances_to_match_loser);
  return terminal.length ? [...terminal].sort(latest)[0] : null;
}

/** "Men's Singles" for MS; other category names unchanged. */
export function ceremonyCategoryLabel(category: string): string {
  const c = category.trim().toUpperCase();
  return (DISCIPLINES as readonly string[]).includes(c) ? DISCIPLINE_LABELS[c as keyof typeof DISCIPLINE_LABELS] : category;
}

/** Medals for one category's matches. */
export function categoryPodium(category: string, matches: readonly CeremonyMatch[]): CategoryPodium {
  const final = findFinal(matches);
  const out: CategoryPodium = { category, label: ceremonyCategoryLabel(category), gold: null, silver: null, bronze: [] };
  if (final && isDecided(final)) {
    out.gold = winnerName(final);
    out.silver = loserName(final);
  }
  const third = matches.find(isThird);
  if (third) {
    const w = isDecided(third) ? winnerName(third) : null;
    out.bronze = w ? [w] : [];
    return out;
  }
  // The matches feeding the final; by name when the rows don't say what they feed.
  let semis = final?.match_code ? matches.filter((m) => !isThird(m) && m.advances_to_match === final.match_code) : [];
  if (semis.length === 0) semis = matches.filter((m) => !isThird(m) && SEMI_NAME.test(m.round_name ?? ""));
  out.bronze = semis
    .filter(isDecided)
    .sort((a, b) => (a.match_number ?? 0) - (b.match_number ?? 0))
    .map(loserName)
    .filter((n): n is string => !!n);
  return out;
}

function categoryOrder(a: string, b: string): number {
  const ia = (DISCIPLINES as readonly string[]).indexOf(a.toUpperCase());
  const ib = (DISCIPLINES as readonly string[]).indexOf(b.toUpperCase());
  if (ia !== ib) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  return a.localeCompare(b);
}

/** Every individual category with at least one medal decided, MS, WS, MD, WD, XD first. */
export function ceremonyPodiums(matches: readonly CeremonyMatch[]): CategoryPodium[] {
  const byCat = new Map<string, CeremonyMatch[]>();
  for (const m of matches) {
    if (m.tie_id || !m.category) continue;
    const list = byCat.get(m.category) ?? [];
    list.push(m);
    byCat.set(m.category, list);
  }
  return [...byCat.keys()]
    .sort(categoryOrder)
    .map((c) => categoryPodium(c, byCat.get(c)!))
    .filter((p) => p.gold || p.silver || p.bronze.length > 0);
}

/** Medal tiers a podium reveals, in ceremony order (bronze first, gold last). */
export function podiumTiers(p: CategoryPodium): MedalTier[] {
  const tiers: MedalTier[] = [];
  if (p.bronze.length) tiers.push("bronze");
  if (p.silver) tiers.push("silver");
  if (p.gold) tiers.push("gold");
  return tiers;
}

export type CeremonyStep =
  | { kind: "category"; podium: number; shown: MedalTier[] }
  | { kind: "end" };

/**
 * Every screen of the ceremony: each category opens with no medal shown,
 * then reveals bronze, silver and gold one tap at a time; a closing screen
 * follows the last category.
 */
export function ceremonySteps(podiums: readonly CategoryPodium[]): CeremonyStep[] {
  const steps: CeremonyStep[] = [];
  podiums.forEach((p, i) => {
    const tiers = podiumTiers(p);
    for (let k = 0; k <= tiers.length; k++) steps.push({ kind: "category", podium: i, shown: tiers.slice(0, k) });
  });
  steps.push({ kind: "end" });
  return steps;
}

/** "Asha & Ravi" → ["Asha", "Ravi"]: each player of a pair gets a certificate. */
export function splitPair(label: string): string[] {
  return label
    .split(/\s+&\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface MedalCertificate {
  recipient: string;
  placement: Extract<Placement, "winner" | "runnerUp" | "third">;
  category: string;
}

/** One certificate per medal winner (each partner of a pair), gold first in each category. */
export function medalCertificates(podiums: readonly CategoryPodium[]): MedalCertificate[] {
  const out: MedalCertificate[] = [];
  const seen = new Set<string>();
  const add = (names: string[], placement: MedalCertificate["placement"], category: string) => {
    for (const label of names) {
      for (const recipient of splitPair(label)) {
        const key = `${category}|${placement}|${recipient.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ recipient, placement, category });
      }
    }
  };
  for (const p of podiums) {
    if (p.gold) add([p.gold], "winner", p.category);
    if (p.silver) add([p.silver], "runnerUp", p.category);
    add(p.bronze, "third", p.category);
  }
  return out;
}
