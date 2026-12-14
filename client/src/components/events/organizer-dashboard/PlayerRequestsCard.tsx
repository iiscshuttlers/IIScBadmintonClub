import { Link } from "wouter";
import { CalendarClock, ChevronRight, Flag, Inbox } from "lucide-react";
import { useOpenMatchRequests } from "@/hooks/queries/useMatchRequests";
import { matchPath } from "@/lib/tournamentRoutes";
import { formatDateTime, formatRelative } from "@/lib/dates";

/**
 * Today tab: what players are waiting on the officials for — reschedule
 * requests and wrong-score reports — each linking to its match page, where
 * it's decided. Hidden when there's nothing (or the feature isn't on yet).
 */
export function PlayerRequestsCard({ tournamentId }: { tournamentId: string }) {
  const q = useOpenMatchRequests(tournamentId);
  const data = q.data;
  if (!data?.available) return null;
  const total = data.reschedules.length + data.reports.length;
  if (total === 0) return null;
  const toDecide = data.reschedules.filter((r) => r.status === "awaiting_officials").length;

  return (
    <section aria-labelledby="player-requests-heading" className="rounded-2xl border border-warning/40 bg-card p-4 space-y-3">
      <h3 id="player-requests-heading" className="flex items-center gap-2 text-sm font-black text-foreground">
        <Inbox className="w-4 h-4 text-warning" aria-hidden /> Player requests ({total})
        {toDecide > 0 && (
          <span className="ml-auto rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-black text-warning">{toDecide} to decide</span>
        )}
      </h3>
      <ul className="space-y-1">
        {data.reschedules.map((r) => (
          <li key={r.id}>
            <Link
              href={matchPath(tournamentId, r.match_id)}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <CalendarClock className="w-4 h-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-foreground">{r.match_label ?? r.match_code ?? "Match"}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  Move to {formatDateTime(r.proposed_at, { weekday: "short", year: "never" })} ·{" "}
                  {r.status === "awaiting_officials" ? "players agreed, your decision" : "waiting for players"}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
        {data.reports.map((r) => (
          <li key={r.id}>
            <Link
              href={matchPath(tournamentId, r.match_id)}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Flag className="w-4 h-4 shrink-0 text-warning" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-foreground">{r.match_label ?? r.match_code ?? "Match"}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  Score reported wrong by {r.reporter_name ?? "a player"} {formatRelative(r.created_at)}: “{r.note}”
                </span>
              </span>
              <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
