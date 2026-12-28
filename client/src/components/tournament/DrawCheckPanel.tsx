/**
 * "Check the draw" on a tournament's Draw tab (public, works signed out).
 *
 * Lists every random draw the organisers made (attempts included, so "drawn 2
 * times" is visible) and lets anyone re-run one: the logged entry list is
 * shuffled again on this device with the logged draw number (lib/fairDraw.ts)
 * and compared with the order that was saved. Shows nothing for tournaments
 * without random draws, and before migration 20261222120000 is applied.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, ShieldCheck, XCircle } from "lucide-react";
import {
  checkDrawRecord,
  drawCountText,
  groupDrawRecords,
  seedsFollowDraw,
  type DrawCheck,
  type DrawRecord,
} from "@/lib/fairDraw";
import { formatDateTime } from "@/lib/dates";
import { drawRecordsKey, fetchDrawCheckContext, fetchDrawRecords, type CurrentEntry } from "@/services/tournament/drawRecords";

export const DRAW_CHECK_SCOPE =
  "Each random draw is recorded before its number exists: first the unseeded entries in their order, then a random number made by the server. " +
  "Re-run shuffles that list with that number on this device (Fisher–Yates with the sfc32 generator, method fairdraw-v1) and compares the result with the order that was saved. " +
  "Published seeds are placed by seeding, not by lot. If the organisers kept players from the same department apart, some unseeded entries then swapped places in round 1 by a fixed rule; that step is not part of this check.";

export function DrawCheckPanel({ tournamentId }: { tournamentId: string }) {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: drawRecordsKey(tournamentId),
    queryFn: () => fetchDrawRecords(tournamentId),
    staleTime: 60_000,
  });
  const records = data?.available && Array.isArray(data.records) ? data.records : [];
  const { data: ctx } = useQuery({
    queryKey: [...drawRecordsKey(tournamentId), "context"],
    queryFn: () => fetchDrawCheckContext(tournamentId),
    enabled: open && records.length > 0,
    staleTime: 60_000,
  });

  if (records.length === 0) return null;
  const groups = groupDrawRecords(records);
  const drawn = Array.isArray(ctx?.drawnCategories) ? ctx.drawnCategories : [];
  const current = Array.isArray(ctx?.entries) ? ctx.entries : [];

  return (
    <section aria-labelledby="draw-check-heading" className="mt-4 rounded-2xl border border-border bg-muted/30 p-3" data-testid="draw-check">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full min-h-[44px] items-center justify-between gap-2 text-left"
      >
        <span className="min-w-0">
          <span id="draw-check-heading" className="flex items-center gap-1.5 text-sm font-black text-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" aria-hidden /> Check the draw
          </span>
          <span className="block text-xs text-muted-foreground">
            {groups.map((g) => `${g.category} ${drawCountText(g.records.length)}`).join(" · ")}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>

      {open && (
        <div className="mt-2 space-y-3">
          <p className="text-[11px] leading-relaxed text-muted-foreground">{DRAW_CHECK_SCOPE}</p>
          {!ctx ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : (
            groups.map((g) => (
              <CategoryDraws
                key={g.category}
                category={g.category}
                records={g.records}
                published={drawn.includes(g.category.trim().toUpperCase())}
                current={current.filter((e) => e.category === g.category)}
              />
            ))
          )}
        </div>
      )}
    </section>
  );
}

function CategoryDraws({
  category,
  records,
  published,
  current,
}: {
  category: string;
  records: DrawRecord[];
  published: boolean;
  current: CurrentEntry[];
}) {
  const latestSaved = [...records].reverse().find((r) => Array.isArray(r.result));
  return (
    <div className="rounded-xl border border-border bg-card p-3" data-testid={`draw-check-${category}`}>
      <h3 className="text-sm font-black text-foreground">
        {category} <span className="font-semibold text-muted-foreground">· {drawCountText(records.length)}</span>
      </h3>
      {!published ? (
        <p className="mt-1 text-xs text-muted-foreground">The details show here once this category's draw is published.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {records.map((r) => (
            <DrawAttempt key={r.id} record={r} isLatestSaved={r.id === latestSaved?.id} current={current} />
          ))}
        </ul>
      )}
    </div>
  );
}

function DrawAttempt({ record, isLatestSaved, current }: { record: DrawRecord; isLatestSaved: boolean; current: CurrentEntry[] }) {
  const [check, setCheck] = useState<DrawCheck | null>(null);
  const saved = Array.isArray(record.result);
  const follows = isLatestSaved ? seedsFollowDraw(record, current) : null;
  const nameOf = new Map((Array.isArray(record.entries) ? record.entries : []).map((e) => [e.id, e.name]));
  const nowName = new Map(current.map((e) => [e.id, (e.display_name ?? "").trim()]));

  return (
    <li className="rounded-lg bg-muted/40 p-2 text-xs" data-testid="draw-attempt">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-foreground">
          <span className="font-bold">Attempt {record.attempt}</span>
          {" · "}
          {formatDateTime(record.created_at)}
          {record.created_by_name ? ` · by ${record.created_by_name}` : ""}
          <span className="block text-muted-foreground">
            Draw number {String(record.draw_number)} · {Array.isArray(record.entries) ? record.entries.length : 0} entries drawn
            {record.fixed_seeds > 0 ? ` · top ${record.fixed_seeds} seeds fixed` : ""}
            {saved ? "" : " · started, not saved"}
          </span>
        </span>
        <button
          type="button"
          onClick={() => setCheck(checkDrawRecord(record))}
          className="rounded-lg border border-border-strong px-2.5 py-1.5 font-black text-foreground hover:bg-muted"
        >
          Re-run
        </button>
      </div>

      {follows && (
        <p className="mt-1 text-muted-foreground">
          {follows === "follows"
            ? "Today's seeds still follow this draw."
            : "Seeds changed after this draw (an entry was added or removed, or seeds were edited by hand)."}
        </p>
      )}

      {check && (
        <div className="mt-2" role="status">
          {check.kind === "match" && (
            <p className="flex items-center gap-1 font-bold text-success">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Re-run gives exactly the order that was saved.
            </p>
          )}
          {check.kind === "mismatch" && (
            <p className="flex items-center gap-1 font-bold text-danger">
              <XCircle className="h-3.5 w-3.5" aria-hidden /> Re-run gives a different order from the saved one (from place {check.firstDifference + 1}).
            </p>
          )}
          {check.kind === "not_saved" && (
            <p className="font-bold text-muted-foreground">This attempt was never saved; here is the order it would have given.</p>
          )}
          {check.kind === "cannot_check" && <p className="font-bold text-warning">This attempt can't be re-run: {check.reason}</p>}
          {check.kind !== "cannot_check" && (
            <ol className="mt-1 grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              {check.recomputed.map((id, i) => {
                const then = nameOf.get(id) ?? "Entry";
                const now = nowName.get(id);
                return (
                  <li key={id} className="truncate text-foreground">
                    <span className="text-muted-foreground">Seed {record.positions[i] ?? "?"}:</span> {then}
                    {now && now !== then ? <span className="text-muted-foreground"> (now {now})</span> : null}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}
