import { supabase } from "@/lib/supabase";
import { optimizeImage } from "@/lib/imageUtils";
import {
  SPONSOR_LOGO_MAX_BYTES,
  SPONSOR_LOGO_TYPES,
  sortSponsors,
  sponsorLogoPath,
  type Sponsor,
} from "@/lib/sponsors";

/**
 * Tournament sponsors (migration 20261222140000). The table is newer than
 * the generated types, so it is read untyped. Until the migration is applied
 * PostgREST answers PGRST205 / 42P01; readers then report
 * `available: false` and every screen simply shows no sponsors.
 */

export const SPONSOR_BUCKET = "tournament_sponsors";
const COLUMNS = "id, tournament_id, name, label, website_url, logo_path, sort_order";

type DbError = { message: string; code?: string };
type Result<T> = PromiseLike<{ data: T; error: DbError | null }>;
interface Filter<T> extends Result<T> {
  eq: (column: string, value: string) => Filter<T>;
  order: (column: string, opts?: { ascending?: boolean }) => Filter<T>;
}
const untyped = supabase as unknown as {
  from: (table: string) => {
    select: (columns: string) => Filter<unknown[] | null>;
    insert: (row: Record<string, unknown>) => { select: (columns: string) => { single: () => Result<unknown> } };
    update: (patch: Record<string, unknown>) => { eq: (column: string, value: string) => Result<null> };
    delete: () => { eq: (column: string, value: string) => Result<null> };
  };
};

/** "This table or column isn't there yet" (migration not applied). */
export function isMissingRelation(error: DbError | null | undefined): boolean {
  return !!error && ["PGRST202", "PGRST204", "PGRST205", "42P01", "42883", "42703"].includes(error.code ?? "");
}

export function sponsorLogoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase.storage.from(SPONSOR_BUCKET).getPublicUrl(path).data.publicUrl || null;
}

function toSponsor(row: Record<string, unknown>): Sponsor {
  const logoPath = typeof row.logo_path === "string" && row.logo_path ? row.logo_path : null;
  return {
    id: String(row.id),
    tournament_id: String(row.tournament_id),
    name: String(row.name ?? ""),
    label: typeof row.label === "string" && row.label ? row.label : null,
    website_url: typeof row.website_url === "string" && row.website_url ? row.website_url : null,
    logo_path: logoPath,
    logo_url: sponsorLogoUrl(logoPath),
    sort_order: Number(row.sort_order ?? 0),
  };
}

export interface SponsorsResult {
  available: boolean;
  sponsors: Sponsor[];
}

/** A tournament's sponsors in display order (plain array: the query cache is persisted). */
export async function fetchTournamentSponsors(tournamentId: string): Promise<SponsorsResult> {
  const { data, error } = await untyped
    .from("tournament_sponsors")
    .select(COLUMNS)
    .eq("tournament_id", tournamentId)
    .order("sort_order", { ascending: true });
  if (isMissingRelation(error)) return { available: false, sponsors: [] };
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return { available: true, sponsors: sortSponsors(rows.map(toSponsor)) };
}

export interface SponsorFields {
  name: string;
  label: string | null;
  website_url: string | null;
}

export async function createSponsor(
  tournamentId: string,
  fields: SponsorFields & { sort_order: number; logo_path?: string | null },
): Promise<Sponsor> {
  const { data, error } = await untyped
    .from("tournament_sponsors")
    .insert({ tournament_id: tournamentId, ...fields })
    .select(COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return toSponsor(data as Record<string, unknown>);
}

export async function updateSponsor(
  id: string,
  patch: Partial<SponsorFields> & { sort_order?: number; logo_path?: string | null },
): Promise<void> {
  const { error } = await untyped.from("tournament_sponsors").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteSponsor(sponsor: Pick<Sponsor, "id" | "logo_path">): Promise<void> {
  const { error } = await untyped.from("tournament_sponsors").delete().eq("id", sponsor.id);
  if (error) throw new Error(error.message);
  if (sponsor.logo_path) await removeSponsorLogo(sponsor.logo_path);
}

/** Saves a new order: only the rows whose position changed. */
export async function saveSponsorOrder(changed: { id: string; sort_order: number }[]): Promise<void> {
  for (const c of changed) await updateSponsor(c.id, { sort_order: c.sort_order });
}

/**
 * Compresses a logo (WebP, at most 600 px wide, transparency kept) and
 * uploads it to the tournament's folder. Returns the storage path.
 */
export async function uploadSponsorLogo(tournamentId: string, file: File): Promise<string> {
  const small = await optimizeImage(file, 600, 0.85);
  if (!(SPONSOR_LOGO_TYPES as readonly string[]).includes(small.type)) {
    throw new Error("Use a PNG, JPEG or WebP image for the logo");
  }
  if (small.size > SPONSOR_LOGO_MAX_BYTES) throw new Error("That logo is too large; try a smaller image");
  const path = sponsorLogoPath(tournamentId, crypto.randomUUID(), small.name);
  const { error } = await supabase.storage
    .from(SPONSOR_BUCKET)
    .upload(path, small, { contentType: small.type, cacheControl: "31536000", upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Best effort: a leftover file is harmless, so failures are only logged. */
export async function removeSponsorLogo(path: string): Promise<void> {
  const { error } = await supabase.storage.from(SPONSOR_BUCKET).remove([path]);
  if (error) console.warn("Couldn't remove the old sponsor logo", error.message);
}
