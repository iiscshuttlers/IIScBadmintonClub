/**
 * Matching typed-in tournament entries ("Ravi Kumar", "Asha & Bina Rao") to
 * club members, for the organiser's "Link app accounts" list and the
 * player's "This is me" button. Suggestions only: an organiser confirms
 * every link (link_tournament_entry, migration 20261206130000).
 */

export interface Member {
  id: string;
  full_name: string | null;
}

/** Lower case, no accents or punctuation, single spaces. */
export function normalizeName(raw: string | null | undefined): string {
  return (raw ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "Asha & Bina", "Asha / Bina", "Asha and Bina" → both names; a single entry → one. */
export function splitPairName(display: string | null | undefined): string[] {
  const parts = (display ?? "")
    .split(/\s*(?:&|\/|\+|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? parts.slice(0, 2) : [];
}

/**
 * How well a typed name fits a member's name, 0 to 1:
 * 1 the same name, 0.9 same first and last word (a middle name or initial
 * differs), 0.8 every word of the shorter name is in the longer one,
 * 0.6 same first word and the other's last word starts with this initial.
 */
export function nameScore(typed: string | null | undefined, member: string | null | undefined): number {
  const a = normalizeName(typed);
  const b = normalizeName(member);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = a.split(" ");
  const tb = b.split(" ");
  if (ta.length > 1 && tb.length > 1 && ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1]) return 0.9;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (short.length > 1 && short.every((w) => long.includes(w))) return 0.8;
  if (short.length >= 1 && ta[0] === tb[0]) {
    const lastA = ta[ta.length - 1];
    const lastB = tb[tb.length - 1];
    if (ta.length > 1 && tb.length > 1 && (lastA.length === 1 ? lastB.startsWith(lastA) : lastB.length === 1 && lastA.startsWith(lastB))) return 0.6;
  }
  return 0;
}

export interface Suggestion {
  member: Member;
  score: number;
}

/** Best members for a typed name, strongest first (score ≥ 0.6, at most `limit`). */
export function suggestMembers(typed: string, members: Member[], limit = 3): Suggestion[] {
  return members
    .map((member) => ({ member, score: nameScore(typed, member.full_name) }))
    .filter((s) => s.score >= 0.6)
    .sort((x, y) => y.score - x.score || (x.member.full_name ?? "").localeCompare(y.member.full_name ?? ""))
    .slice(0, limit);
}

/**
 * The one member a name surely means: an exact match that no other member
 * shares. Used by "Link all exact matches"; anything less waits for a person.
 */
export function exactMember(typed: string, members: Member[]): Member | null {
  const hits = members.filter((m) => nameScore(typed, m.full_name) === 1);
  return hits.length === 1 ? hits[0] : null;
}

export interface LinkableEntry {
  id: string;
  category: string;
  display_name: string | null;
  player_id: string | null;
  partner_id: string | null;
}

export interface LinkPlan {
  entry: LinkableEntry;
  playerId: string | null;
  partnerId: string | null;
}

/**
 * Exact, unambiguous links for every unlinked slot: singles take the one
 * name, doubles their first and second names. A member already used in the
 * same category isn't used twice.
 */
export function planExactLinks(entries: LinkableEntry[], members: Member[], isDoubles: (category: string) => boolean): LinkPlan[] {
  const used = new Map<string, Set<string>>();
  for (const e of entries) {
    const set = used.get(e.category) ?? new Set<string>();
    if (e.player_id) set.add(e.player_id);
    if (e.partner_id) set.add(e.partner_id);
    used.set(e.category, set);
  }
  const plans: LinkPlan[] = [];
  for (const e of entries) {
    const taken = used.get(e.category)!;
    const names = isDoubles(e.category) ? splitPairName(e.display_name) : [e.display_name ?? ""];
    const pick = (name: string | undefined) => {
      if (!name) return null;
      const m = exactMember(name, members);
      return m && !taken.has(m.id) ? m.id : null;
    };
    const playerId = e.player_id ? null : pick(names[0]);
    if (playerId) taken.add(playerId);
    const partnerId = isDoubles(e.category) && !e.partner_id ? pick(names[1]) : null;
    if (partnerId) taken.add(partnerId);
    if (playerId || partnerId) plans.push({ entry: e, playerId, partnerId });
  }
  return plans;
}

/** Which side of an entry a member's name fits ("This is me"), if any. */
export function claimRole(entry: LinkableEntry, myName: string | null | undefined, doubles: boolean): "player" | "partner" | null {
  const names = doubles ? splitPairName(entry.display_name) : [entry.display_name ?? ""];
  if (!entry.player_id && nameScore(names[0], myName) >= 0.8) return "player";
  if (doubles && !entry.partner_id && nameScore(names[1], myName) >= 0.8) return "partner";
  return null;
}
