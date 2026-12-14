import type { AdminLogEntry } from "@/services/adminService";
import { toTimestamp } from "@/lib/dates";

/**
 * The History → Timeline panel interleaves two stores of admin actions:
 * - `admin_logs` (adminService.logAction): what happened, with free-form details;
 * - `admin_history` (AdminHistoryContext.recordAction): before/after snapshots
 *   that power undo. Only these rows can be undone.
 * Both are paged newest-first; this module merges what has been loaded.
 */

/** One admin_history row as the panel reads it. */
export interface ChangeRow {
  id: string;
  admin_id: string | null;
  action_type: string;
  entity_type: string;
  entity_id: string | null;
  before_state: unknown;
  after_state: unknown;
  label: string;
  created_at: string;
}

export type TimelineEntry =
  | { kind: "log"; key: string; at: string; admin: string; log: AdminLogEntry }
  | { kind: "change"; key: string; at: string; admin: string; change: ChangeRow };

export interface TimelineFilter {
  /** Only rows that can be undone (admin_history). */
  undoableOnly: boolean;
  /** Admin label as shown in the list; null = everyone. */
  admin: string | null;
  /** admin_history entity type (table name); null = every type. Log rows have no type. */
  entityType: string | null;
}

export const ALL_ENTRIES: TimelineFilter = { undoableOnly: false, admin: null, entityType: null };

/** "raja@iisc.ac.in" → "raja" (how both panels have always named admins). */
export function adminLabel(email: string | null | undefined): string | null {
  const local = (email ?? "").split("@")[0].trim();
  return local || null;
}

/**
 * Who made a change: the admin's e-mail (from the admin-only private lookup),
 * else the signed-in admin's own e-mail when it is their row, else "Unknown admin".
 */
export function changeAdminLabel(
  adminId: string | null,
  emails: Record<string, string | null | undefined>,
  me?: { id: string; email?: string | null } | null,
): string {
  if (adminId) {
    const known = adminLabel(emails[adminId]);
    if (known) return known;
    if (me && me.id === adminId) return adminLabel(me.email) ?? "You";
  }
  return "Unknown admin";
}

const at = (iso: string) => {
  const t = toTimestamp(iso);
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Newest first. While a source still has older pages, rows older than its
 * oldest loaded row are held back: the unloaded page could hold rows that
 * belong before them, so showing them would leave a silent gap.
 */
export function mergeTimeline(
  logs: AdminLogEntry[],
  changes: ChangeRow[],
  opts: {
    logsHaveMore: boolean;
    changesHaveMore: boolean;
    emails?: Record<string, string | null | undefined>;
    me?: { id: string; email?: string | null } | null;
  },
): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...logs.map((log): TimelineEntry => ({
      kind: "log",
      key: `log-${log.id}`,
      at: log.created_at,
      admin: adminLabel(log.admin_email) ?? "Unknown admin",
      log,
    })),
    ...changes.map((change): TimelineEntry => ({
      kind: "change",
      key: `change-${change.id}`,
      at: change.created_at,
      admin: changeAdminLabel(change.admin_id, opts.emails ?? {}, opts.me),
      change,
    })),
  ];
  entries.sort((a, b) => at(b.at) - at(a.at));

  const oldest = (rows: { created_at: string }[]) => Math.min(...rows.map((r) => at(r.created_at)));
  let cutoff = -Infinity;
  if (opts.logsHaveMore && logs.length) cutoff = Math.max(cutoff, oldest(logs));
  if (opts.changesHaveMore && changes.length) cutoff = Math.max(cutoff, oldest(changes));
  return entries.filter((e) => at(e.at) >= cutoff);
}

export function filterTimeline(entries: TimelineEntry[], filter: TimelineFilter): TimelineEntry[] {
  return entries.filter((e) => {
    if (filter.undoableOnly && e.kind !== "change") return false;
    if (filter.admin && e.admin !== filter.admin) return false;
    if (filter.entityType && (e.kind !== "change" || e.change.entity_type !== filter.entityType)) return false;
    return true;
  });
}

/** Choices for the admin and type filters, from what is loaded. */
export function timelineFacets(entries: TimelineEntry[]): { admins: string[]; entityTypes: string[] } {
  const admins = new Set<string>();
  const types = new Set<string>();
  for (const e of entries) {
    admins.add(e.admin);
    if (e.kind === "change" && e.change.entity_type) types.add(e.change.entity_type);
  }
  return { admins: [...admins].sort(), entityTypes: [...types].sort() };
}

/** "tournament_matches" → "Tournament matches". */
export function entityTypeLabel(type: string): string {
  const words = type.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Other";
}
