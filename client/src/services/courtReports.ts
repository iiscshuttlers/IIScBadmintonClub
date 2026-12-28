import { supabase } from "@/lib/supabase";
import { optimizeImage } from "@/lib/imageUtils";
import {
  PHOTO_BUCKET,
  PHOTO_MAX_BYTES,
  parseCourtReports,
  photoExtension,
  photoObjectName,
  type CourtReportList,
} from "@/lib/courtReports";

/**
 * Court problem reports, all through server functions (migration
 * 20261222170000). They're newer than the generated types, so they're called
 * untyped; until the migration is applied PostgREST answers PGRST202 and the
 * list reports `available: false`, which hides the feature.
 */

type RpcError = { message: string; code?: string };
const untyped = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;
};

/** "Not applied yet" codes: no such function / table / column. */
export function isFeatureMissing(error: { code?: string } | null | undefined): boolean {
  return !!error && ["PGRST202", "PGRST205", "42P01", "42883", "42703"].includes(error.code ?? "");
}

export async function fetchCourtReports(includeClosed = false): Promise<CourtReportList> {
  const { data, error } = await untyped.rpc("list_court_problem_reports", { p_include_closed: includeClosed });
  if (error) {
    if (isFeatureMissing(error)) return { available: false, isAdmin: false, reports: [] };
    throw new Error(error.message);
  }
  return { available: true, ...parseCourtReports(data) };
}

async function uploadPhoto(authUserId: string, photo: File): Promise<string> {
  const small = await optimizeImage(photo, 1280, 0.8);
  const ext = photoExtension(small.type);
  if (!ext) throw new Error("That photo type can't be sent. Try a JPG or PNG.");
  if (small.size > PHOTO_MAX_BYTES) throw new Error("That photo is too large (3 MB at most).");
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
  const path = photoObjectName(authUserId, ext, random);
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, small, { contentType: small.type, upsert: false });
  if (error) throw new Error("The photo didn't upload. Try again, or send the report without it.");
  return path;
}

export async function reportCourtProblem(input: {
  authUserId: string;
  playerId: string;
  court: number | null;
  description: string;
  photo?: File | null;
}): Promise<void> {
  const path = input.photo ? await uploadPhoto(input.authUserId, input.photo) : null;
  const { error } = await untyped.rpc("report_court_problem", {
    p_player_id: input.playerId,
    p_court: input.court,
    p_description: input.description.trim(),
    p_photo_path: path,
  });
  if (error) {
    // Don't leave an orphaned photo behind (best effort).
    if (path) await supabase.storage.from(PHOTO_BUCKET).remove([path]).then(() => undefined, () => undefined);
    throw new Error(isFeatureMissing(error) ? "Reporting isn't available yet." : error.message);
  }
}

export async function resolveCourtReport(id: string, fixed: boolean, note: string): Promise<void> {
  const { error } = await untyped.rpc("resolve_court_problem_report", {
    p_report_id: id,
    p_fixed: fixed,
    p_note: note.trim() || null,
  });
  if (error) throw new Error(error.message);
}

/** Short-lived links to report photos (private bucket), as a plain record path → URL. */
export async function fetchCourtReportPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const row of data) {
    if (row.path && row.signedUrl && !row.error) out[row.path] = row.signedUrl;
  }
  return out;
}
