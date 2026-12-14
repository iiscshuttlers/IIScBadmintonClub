import { friendlySlotLabel } from "@/lib/slotLabel";
import { formatTime } from "@/lib/dates";
import type { CourtGroup, PrintMatch } from "@/lib/printSheets";

/**
 * Order of play per court as printable tables: one block per physical court
 * (courtKey groups "1", "C1" and "Court 1"), matches in playing order.
 */
export function OrderOfPlayTable({ groups }: { groups: CourtGroup<PrintMatch>[] }) {
  if (groups.length === 0) return null;
  return (
    <section className="print-order space-y-4" aria-label="Order of play">
      {groups.map((g) => (
        <div key={g.key ?? "none"} className="print-avoid-break overflow-x-auto rounded-2xl border border-border-strong bg-card text-foreground">
          <h3 className="border-b border-border-strong px-3 py-2 text-sm font-black">
            {g.label} <span className="font-bold text-muted-foreground">· {g.matches.length} match{g.matches.length === 1 ? "" : "es"}</span>
          </h3>
          <table className="w-full min-w-[32rem] border-collapse text-sm">
            <thead>
              <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <th className="w-10 px-3 py-1.5">#</th>
                <th className="w-20 px-2 py-1.5">Time</th>
                <th className="w-28 px-2 py-1.5">Match</th>
                <th className="px-2 py-1.5">Players</th>
                <th className="w-24 px-2 py-1.5">Result</th>
              </tr>
            </thead>
            <tbody>
              {g.matches.map((m, i) => (
                <tr key={m.id} className="border-t border-border">
                  <td className="px-3 py-1.5 font-bold tabular-nums">{i + 1}</td>
                  <td className="px-2 py-1.5 tabular-nums">{m.scheduled_at ? formatTime(m.scheduled_at) : "—"}</td>
                  <td className="px-2 py-1.5">
                    <span className="font-bold">{m.match_code ?? ""}</span>
                    {m.round_name ? <span className="block text-[11px] text-muted-foreground">{m.round_name}</span> : null}
                  </td>
                  <td className="px-2 py-1.5 leading-snug">
                    {friendlySlotLabel(m.team1_label) || "To be decided"}
                    <span className="text-muted-foreground"> vs </span>
                    {friendlySlotLabel(m.team2_label) || "To be decided"}
                  </td>
                  <td className="px-2 py-1.5">
                    <span className="block h-5 border-b border-border-strong" aria-hidden />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
