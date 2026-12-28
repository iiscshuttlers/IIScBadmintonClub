/**
 * Tournament sponsors (migration 20261222140000): pure rules shared by the
 * organiser editor and every screen that shows sponsors. No sponsors means
 * nothing is shown anywhere, so callers only need `sponsors.length`.
 */

export interface Sponsor {
  id: string;
  tournament_id: string;
  name: string;
  label: string | null;
  website_url: string | null;
  /** Storage path in the tournament_sponsors bucket ("<tournament id>/<file>"). */
  logo_path: string | null;
  /** Public URL of the logo, filled in by the service. */
  logo_url: string | null;
  sort_order: number;
}

export interface SponsorDraft {
  name: string;
  label: string;
  website: string;
}

export const SPONSOR_LIMITS = { name: 80, label: 40, website: 300 } as const;

/** Logos larger than this (after compression) are refused by the bucket. */
export const SPONSOR_LOGO_MAX_BYTES = 1024 * 1024;
export const SPONSOR_LOGO_TYPES = ["image/webp", "image/png", "image/jpeg"] as const;

/**
 * A website as typed ("acme.in", "https://acme.in/") → a safe https/http URL,
 * or null when empty. Returns undefined when it can't be a web address.
 */
export function normaliseWebsite(input: string | null | undefined): string | null | undefined {
  const raw = (input ?? "").trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  // Needs a real host name ("acme" alone is a typo, "acme.in" is fine).
  if (!url.hostname.includes(".") || /\s/.test(raw)) return undefined;
  if (url.username || url.password) return undefined;
  const out = url.toString();
  return out.length <= SPONSOR_LIMITS.website ? out : undefined;
}

export interface SponsorDraftCheck {
  ok: boolean;
  errors: Partial<Record<keyof SponsorDraft, string>>;
  value: { name: string; label: string | null; website_url: string | null };
}

/** Validates the editor's fields the same way the database checks them. */
export function checkSponsorDraft(draft: SponsorDraft): SponsorDraftCheck {
  const name = draft.name.trim().replace(/\s+/g, " ");
  const label = draft.label.trim().replace(/\s+/g, " ");
  const website = normaliseWebsite(draft.website);
  const errors: SponsorDraftCheck["errors"] = {};
  if (!name) errors.name = "Add the sponsor's name";
  else if (name.length > SPONSOR_LIMITS.name) errors.name = `Keep the name under ${SPONSOR_LIMITS.name} characters`;
  if (label.length > SPONSOR_LIMITS.label) errors.label = `Keep the label under ${SPONSOR_LIMITS.label} characters`;
  if (website === undefined) errors.website = "Use a web address like https://example.com";
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: { name, label: label || null, website_url: website ?? null },
  };
}

/** Display order: the organiser's order, then name. */
export function sortSponsors<T extends Pick<Sponsor, "sort_order" | "name">>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

/**
 * Moves one sponsor up or down and renumbers everyone 0..n-1. Returns the
 * rows whose sort_order changed (what needs saving).
 */
export function moveSponsor<T extends Pick<Sponsor, "id" | "sort_order" | "name">>(
  list: readonly T[],
  id: string,
  direction: -1 | 1,
): { order: T[]; changed: { id: string; sort_order: number }[] } {
  const order = sortSponsors(list);
  const i = order.findIndex((s) => s.id === id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= order.length) return { order, changed: [] };
  [order[i], order[j]] = [order[j], order[i]];
  const changed: { id: string; sort_order: number }[] = [];
  const renumbered = order.map((s, index) => {
    if (s.sort_order !== index) changed.push({ id: s.id, sort_order: index });
    return { ...s, sort_order: index };
  });
  return { order: renumbered, changed };
}

/** Next sort_order for a new sponsor: after everyone else. */
export function nextSortOrder(list: readonly Pick<Sponsor, "sort_order">[]): number {
  return list.reduce((max, s) => Math.max(max, s.sort_order + 1), 0);
}

/** "Acme", "Acme and Shuttle Co", "Acme, Shuttle Co and Smash Ltd". */
export function sponsorNames(list: readonly Pick<Sponsor, "name">[]): string {
  const names = list.map((s) => s.name.trim()).filter(Boolean);
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Storage path for a new logo: in the tournament's own folder, unique per upload. */
export function sponsorLogoPath(tournamentId: string, uniqueId: string, fileName: string): string {
  const ext = (/\.(webp|png|jpe?g)$/i.exec(fileName)?.[1] ?? "webp").toLowerCase().replace("jpeg", "jpg");
  return `${tournamentId}/${uniqueId}.${ext}`;
}

/** Host name shown under a sponsor in the editor ("acme.in"). */
export function websiteHost(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
