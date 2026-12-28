/**
 * Court problem reports (Club → Courts → "Report a problem"); migration
 * 20261222170000. Members report a problem on a court or the venue, admins
 * close it as fixed or not a problem. Pure helpers here; I/O lives in
 * services/courtReports.ts.
 */

export type CourtReportStatus = "open" | "fixed" | "not_a_problem";

export interface CourtReport {
  id: string;
  /** Court number; null = "Venue / other". */
  court: number | null;
  description: string;
  /** Object name in the private court-reports bucket, or null. */
  photo_path: string | null;
  status: CourtReportStatus;
  /** The signed-in member reported it. */
  mine: boolean;
  /** Admins only. */
  reporter_name: string | null;
  resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface CourtReportList {
  /** False until the migration is applied: hide the feature. */
  available: boolean;
  isAdmin: boolean;
  reports: CourtReport[];
}

/** The club has three courts (Club → Courts). */
export const COURT_NUMBERS = [1, 2, 3] as const;
export const DESCRIPTION_MIN = 5;
export const DESCRIPTION_MAX = 500;
export const NOTE_MAX = 300;
/** Same limit as report_court_problem. */
export const MAX_OPEN_PER_MEMBER = 3;
/** The bucket also caps uploads at 3 MB. */
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
export const PHOTO_BUCKET = "court-reports";

export function courtLabel(court: number | null | undefined): string {
  return court == null ? "Venue / other" : `Court ${court}`;
}

export const COURT_CHOICES: { value: number | null; label: string }[] = [
  ...COURT_NUMBERS.map((n) => ({ value: n as number | null, label: courtLabel(n) })),
  { value: null, label: courtLabel(null) },
];

/** Why the form can't be sent yet, or null when it can. */
export function descriptionProblem(description: string): string | null {
  const len = description.trim().length;
  if (len < DESCRIPTION_MIN) return `Say a little more (at least ${DESCRIPTION_MIN} characters).`;
  if (len > DESCRIPTION_MAX) return `Keep it under ${DESCRIPTION_MAX} characters.`;
  return null;
}

export function myOpenCount(reports: readonly CourtReport[]): number {
  return reports.filter((r) => r.mine && r.status === "open").length;
}

export function canReportMore(reports: readonly CourtReport[]): boolean {
  return myOpenCount(reports) < MAX_OPEN_PER_MEMBER;
}

/** Open reports on the same court (or the venue), shown before sending to avoid duplicates. */
export function openOnCourt(reports: readonly CourtReport[], court: number | null): CourtReport[] {
  return reports.filter((r) => r.status === "open" && (r.court ?? null) === court);
}

const EXTENSIONS: Record<string, string> = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };

/** File extension for an upload the bucket accepts, or null (HEIC that didn't convert, PDFs…). */
export function photoExtension(type: string): string | null {
  return EXTENSIONS[type.toLowerCase()] ?? null;
}

/**
 * Storage object name: the uploader's own folder (the storage policy and
 * report_court_problem both check it), then a random file name.
 */
export function photoObjectName(authUserId: string, ext: string, random: string, now = Date.now()): string {
  const safe = random.replace(/[^A-Za-z0-9]/g, "").slice(0, 16) || "photo";
  return `${authUserId.toLowerCase()}/${now}-${safe}.${ext}`;
}

const STATUSES: readonly CourtReportStatus[] = ["open", "fixed", "not_a_problem"];

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Defensive parse of list_court_problem_reports' JSON. */
export function parseCourtReports(raw: unknown): { isAdmin: boolean; reports: CourtReport[] } {
  const obj = (raw && typeof raw === "object" ? raw : {}) as { is_admin?: unknown; reports?: unknown };
  const rows = Array.isArray(obj.reports) ? obj.reports : [];
  const reports: CourtReport[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const id = str(r.id);
    const description = str(r.description);
    const created = str(r.created_at);
    if (!id || !description || !created) continue;
    const court = typeof r.court === "number" && Number.isFinite(r.court) ? r.court : null;
    const status = STATUSES.includes(r.status as CourtReportStatus) ? (r.status as CourtReportStatus) : "open";
    reports.push({
      id,
      court,
      description,
      photo_path: str(r.photo_path),
      status,
      mine: r.mine === true,
      reporter_name: str(r.reporter_name),
      resolution_note: str(r.resolution_note),
      resolved_at: str(r.resolved_at),
      created_at: created,
    });
  }
  return { isAdmin: obj.is_admin === true, reports };
}

/** What the reporter sees for one of their own closed reports. */
export function closedLabel(r: Pick<CourtReport, "status">): string {
  if (r.status === "fixed") return "Fixed";
  if (r.status === "not_a_problem") return "Checked: nothing to fix";
  return "Open";
}
