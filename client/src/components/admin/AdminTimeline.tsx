import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock, History, Loader2, RefreshCw, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { adminService, type AdminLogEntry } from "@/services/adminService";
import { fetchAdminPrivate } from "@/services/playerPrivateService";
import { useAuth } from "@/contexts/AuthContext";
import { useAdminHistory, type ActionType, type HistoryEntry } from "@/contexts/AdminHistoryContext";
import { formatDateTime } from "@/lib/dates";
import {
  ALL_ENTRIES, entityTypeLabel, filterTimeline, mergeTimeline, timelineFacets,
  type ChangeRow, type TimelineEntry, type TimelineFilter,
} from "./timelineEntries";

const PAGE_SIZE = 50;

const btnBase =
  "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const selectCls =
  "min-h-[44px] w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary";

/** Colour of an activity-log action, by what the words say it did. */
function logActionTone(action: string): string {
  const a = action.toLowerCase();
  if (a.includes("delete") || a.includes("remove")) return "bg-danger/15 text-danger border-danger/30";
  if (a.includes("override") || a.includes("uphold")) return "bg-warning/15 text-warning border-warning/30";
  if (a.includes("approved") || a.includes("saved") || a.includes("updated")) return "bg-primary/15 text-primary border-primary/40";
  return "bg-info/15 text-info border-info/30";
}

function changeActionTone(action: string): string {
  if (action === "delete") return "bg-danger/15 text-danger border-danger/30";
  if (action === "create") return "bg-primary/15 text-primary border-primary/40";
  if (action === "update") return "bg-info/15 text-info border-info/30";
  return "bg-muted text-muted-foreground border-border-strong";
}

/** Activity-log details: a JSON object as key/value chips, anything else as text. */
function LogDetails({ details }: { details: AdminLogEntry["details"] }) {
  if (details == null || details === "") return null;
  let parsed: unknown = details;
  if (typeof details === "string") {
    try {
      parsed = JSON.parse(details);
    } catch {
      parsed = details;
    }
  }
  if (typeof parsed === "object" && parsed !== null) {
    return (
      <dl className="mt-2 w-fit max-w-full space-y-1.5 rounded-xl border border-border/50 bg-muted/30 p-2">
        {Object.entries(parsed as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="flex flex-wrap items-center gap-2">
            <dt className="shrink-0 text-[10px] font-bold capitalize text-muted-foreground">{k.replace(/_/g, " ")}:</dt>
            <dd className="min-w-0">
              {Array.isArray(v) ? (
                <span className="flex flex-wrap gap-1">
                  {v.map((item, i) => (
                    <span key={i} className="rounded bg-foreground/10 px-1.5 py-0.5 text-[10px] font-black text-soft">{String(item)}</span>
                  ))}
                </span>
              ) : typeof v === "object" && v !== null ? (
                <span className="break-words rounded-lg bg-muted p-1.5 font-mono text-[10px] text-muted-foreground">{JSON.stringify(v)}</span>
              ) : (
                <span className="rounded-md bg-foreground/10 px-2 py-0.5 text-[10px] font-black text-soft">{String(v)}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <p className="mt-1.5 break-words text-xs font-medium text-muted-foreground">{String(parsed)}</p>;
}

function toHistoryEntry(row: ChangeRow): HistoryEntry {
  return {
    id: row.id,
    action_type: row.action_type as ActionType,
    entity_type: row.entity_type,
    entity_id: row.entity_id ?? undefined,
    before_state: row.before_state,
    after_state: row.after_state,
    label: row.label,
    created_at: row.created_at,
  };
}

/**
 * History → Timeline: every admin action newest first. Activity-log rows say
 * what happened; change rows (admin_history) carry before/after snapshots and
 * can be undone. Replaces the separate Activity Log and Undo History panels.
 */
export function AdminTimeline() {
  const { session } = useAuth();
  const { undo, revertAction, lastAction, reloadTrigger } = useAdminHistory();

  const [logs, setLogs] = useState<AdminLogEntry[]>([]);
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [pages, setPages] = useState({ logs: 0, changes: 0 });
  const [more, setMore] = useState({ logs: false, changes: false });
  const [emails, setEmails] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState<{ logs: boolean; changes: boolean }>({ logs: false, changes: false });
  const [filter, setFilter] = useState<TimelineFilter>(ALL_ENTRIES);

  const fetchLogs = async (page: number) => {
    try {
      return { rows: await adminService.getLogs(page, PAGE_SIZE), ok: true };
    } catch (error: any) {
      toast.error(error?.code === "42P01" ? "admin_logs table not found. Run the DB migration first." : "Couldn't load the activity log");
      return { rows: [] as AdminLogEntry[], ok: false };
    }
  };

  const fetchChanges = async (page: number) => {
    const { data, error } = await adminService.getAdminHistoryPage(page, PAGE_SIZE);
    if (error) {
      toast.error("Couldn't load undo history: " + error.message);
      return { rows: [] as ChangeRow[], ok: false };
    }
    return { rows: (data ?? []) as ChangeRow[], ok: true };
  };

  const load = useCallback(async () => {
    setLoading(true);
    const [l, c] = await Promise.all([fetchLogs(0), fetchChanges(0)]);
    setLogs(l.rows);
    setChanges(c.rows);
    setPages({ logs: 0, changes: 0 });
    setMore({ logs: l.rows.length === PAGE_SIZE, changes: c.rows.length === PAGE_SIZE });
    setFailed({ logs: !l.ok, changes: !c.ok });
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reload after every undo/redo (the undone row leaves admin_history).
  useEffect(() => { void load(); }, [load, reloadTrigger]);

  // Name admins on change rows by e-mail, like the activity log does.
  useEffect(() => {
    const missing = [...new Set(changes.map((c) => c.admin_id).filter((id): id is string => !!id && !(id in emails)))];
    if (missing.length === 0) return;
    let cancelled = false;
    fetchAdminPrivate(missing)
      .then((map) => {
        if (cancelled) return;
        setEmails((prev) => {
          const next = { ...prev };
          for (const id of missing) next[id] = map[id]?.email ?? map[id]?.iisc_email ?? null;
          return next;
        });
      })
      .catch(() => {
        if (cancelled) return;
        setEmails((prev) => Object.fromEntries([...Object.entries(prev), ...missing.map((id) => [id, null])]));
      });
    return () => { cancelled = true; };
  }, [changes, emails]);

  const loadMore = async () => {
    setLoadingMore(true);
    const next = { logs: pages.logs + 1, changes: pages.changes + 1 };
    const [l, c] = await Promise.all([
      more.logs ? fetchLogs(next.logs) : Promise.resolve(null),
      more.changes ? fetchChanges(next.changes) : Promise.resolve(null),
    ]);
    if (l) {
      setLogs((prev) => [...prev, ...l.rows]);
      setMore((m) => ({ ...m, logs: l.ok && l.rows.length === PAGE_SIZE }));
    }
    if (c) {
      setChanges((prev) => [...prev, ...c.rows]);
      setMore((m) => ({ ...m, changes: c.ok && c.rows.length === PAGE_SIZE }));
    }
    setPages({ logs: l ? next.logs : pages.logs, changes: c ? next.changes : pages.changes });
    setLoadingMore(false);
  };

  const me = session ? { id: session.user.id, email: session.user.email } : null;
  const merged = useMemo(
    () => mergeTimeline(logs, changes, { logsHaveMore: more.logs, changesHaveMore: more.changes, emails, me }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logs, changes, more.logs, more.changes, emails, me?.id, me?.email],
  );
  const facets = useMemo(() => timelineFacets(merged), [merged]);
  const shown = useMemo(() => filterTimeline(merged, filter), [merged, filter]);
  const filtered = filter.undoableOnly || !!filter.admin || !!filter.entityType;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-lg font-black text-foreground">
          <History className="h-5 w-5 text-info" aria-hidden /> Admin timeline
        </h2>
        <button
          type="button"
          onClick={() => void load()}
          className={`${btnBase} text-muted-foreground hover:bg-muted hover:text-foreground`}
          aria-label="Refresh the admin timeline"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden /> Refresh
        </button>
      </div>

      <p className="text-xs text-muted-foreground">
        Every admin action, newest first. Changes marked <strong className="text-foreground">Undoable</strong> can be
        reverted one at a time; reverting an older change can overwrite newer edits to the same record.
      </p>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div role="group" aria-label="Show" className="flex gap-1 rounded-xl border border-border bg-card p-1">
          {([
            [false, "All"],
            [true, "Undoable"],
          ] as const).map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={filter.undoableOnly === value}
              onClick={() => setFilter((f) => ({ ...f, undoableOnly: value }))}
              className={`${btnBase} flex-1 ${filter.undoableOnly === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="block">
          <span className="sr-only">Admin</span>
          <select
            value={filter.admin ?? ""}
            onChange={(e) => setFilter((f) => ({ ...f, admin: e.target.value || null }))}
            className={selectCls}
            aria-label="Filter by admin"
          >
            <option value="">Every admin</option>
            {facets.admins.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="sr-only">Record type</span>
          <select
            value={filter.entityType ?? ""}
            onChange={(e) => setFilter((f) => ({ ...f, entityType: e.target.value || null }))}
            className={selectCls}
            aria-label="Filter by record type"
          >
            <option value="">Every record type</option>
            {facets.entityTypes.map((t) => <option key={t} value={t}>{entityTypeLabel(t)}</option>)}
          </select>
        </label>
      </div>

      {loading && merged.length === 0 ? (
        <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading" /></div>
      ) : shown.length === 0 ? (
        <div className="rounded-3xl border border-border bg-card py-12 text-center">
          <History className="mx-auto mb-3 h-12 w-12 text-muted-foreground" aria-hidden />
          <p className="font-bold text-muted-foreground">
            {failed.logs && failed.changes ? "Couldn't load the timeline." : filtered ? "Nothing matches these filters." : "No admin actions recorded yet."}
          </p>
          {filtered ? (
            <button type="button" onClick={() => setFilter(ALL_ENTRIES)} className={`${btnBase} mt-2 text-primary hover:bg-muted`}>
              Clear filters
            </button>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">Actions appear here once admins start making changes.</p>
          )}
        </div>
      ) : (
        <ol className="space-y-2" aria-label="Admin actions, newest first">
          {shown.map((entry) => (
            <TimelineRow
              key={entry.key}
              entry={entry}
              isLatestUndo={entry.kind === "change" && entry.change.id === lastAction?.id}
              onUndo={undo}
              onRevert={(row) => revertAction(toHistoryEntry(row))}
            />
          ))}
        </ol>
      )}

      {(failed.logs || failed.changes) && merged.length > 0 && (
        <p role="status" className="text-xs text-warning">
          {failed.logs ? "The activity log didn't load" : "Undo history didn't load"}, so this list is incomplete.
        </p>
      )}

      {(more.logs || more.changes) && !loading && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className={`${btnBase} border border-border bg-card px-4 text-soft hover:bg-muted disabled:opacity-50`}
          >
            {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Load older actions
          </button>
        </div>
      )}
    </div>
  );
}

function TimelineRow({
  entry,
  isLatestUndo,
  onUndo,
  onRevert,
}: {
  entry: TimelineEntry;
  isLatestUndo: boolean;
  onUndo: () => Promise<void>;
  onRevert: (row: ChangeRow) => Promise<void>;
}) {
  return (
    <li className={`rounded-2xl border bg-card p-4 shadow-sm ${isLatestUndo ? "border-info/40" : "border-border"}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
            <span aria-hidden>·</span>
            <span className="font-bold text-soft">{entry.admin}</span>
            {entry.kind === "change" && (
              <span className="rounded-md border border-info/30 bg-info/10 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-info">
                Undoable
              </span>
            )}
          </p>

          {entry.kind === "log" ? (
            <div className="mt-2 flex flex-col items-start gap-1">
              <span className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${logActionTone(entry.log.action)}`}>
                {entry.log.action.replace(/_/g, " ")}
              </span>
              <LogDetails details={entry.log.details} />
            </div>
          ) : (
            <div className="mt-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${changeActionTone(entry.change.action_type)}`}>
                  {entry.change.action_type}
                </span>
                <span className="min-w-0 break-words text-sm font-bold text-soft">{entry.change.label}</span>
              </div>
              <p className="mt-1.5 inline-block rounded bg-muted/50 px-2 py-1 font-mono text-[10px] text-muted-foreground">
                Table: {entry.change.entity_type}
                {entry.change.entity_id ? ` | ID: ${entry.change.entity_id.split("-")[0]}…` : ""}
              </p>
            </div>
          )}
        </div>

        {entry.kind === "change" && (
          <div className="shrink-0">
            {isLatestUndo ? (
              <button
                type="button"
                onClick={() => void onUndo()}
                aria-label={`Undo: ${entry.change.label}`}
                className={`${btnBase} w-full border border-border-strong bg-muted text-soft hover:bg-muted-strong sm:w-auto`}
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onRevert(entry.change)}
                aria-label={`Revert: ${entry.change.label}`}
                title="Revert this change (it may overwrite newer edits to the same record)"
                className={`${btnBase} w-full border border-border-strong bg-muted text-muted-foreground hover:border-danger/40 hover:bg-danger/10 hover:text-danger sm:w-auto`}
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden /> Revert
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
