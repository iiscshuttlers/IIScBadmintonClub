import { X } from "lucide-react";
import type { TournamentMatchInsert } from "@/lib/bracketGenerator";
import { friendlySlotLabel } from "@/lib/slotLabel";
import { isPlaceholderLabel } from "@/components/tournament/bracketLayout";

/**
 * The draw as Generate Bracket would make it right now, without saving
 * anything: every stage where an entry is placed by name, plus the
 * repechage pairings. Lets the organiser check seeds and duplicates first.
 */
export function DrawPreview({ rows, onClose }: { rows: TournamentMatchInsert[]; onClose: () => void }) {
  const stages = new Map<number, { name: string; rows: TournamentMatchInsert[] }>();
  for (const r of rows) {
    const s = stages.get(r.round) ?? { name: r.round_name, rows: [] };
    s.rows.push(r);
    stages.set(r.round, s);
  }
  const shown = [...stages.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, s]) => s)
    .filter((s) =>
      s.name === "Repechage" ||
      s.rows.some((r) => !isPlaceholderLabel(r.team1_label) || !isPlaceholderLabel(r.team2_label)),
    );

  return (
    <div className="rounded-xl border border-border-strong bg-muted/40 p-3 space-y-3" aria-label="Draw preview">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-black text-foreground">Draw preview · {rows.length} matches</p>
          <p className="text-[11px] text-muted-foreground">Nothing is saved until you click Generate Bracket. Check the seeds and look for duplicates.</p>
        </div>
        <button onClick={onClose} aria-label="Close preview" className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted">
          <X className="w-4 h-4" />
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-warning">Not enough entries to make a draw.</p>
      ) : (
        shown.map((s) => (
          <div key={s.name}>
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">{s.name}</p>
            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5">
              {[...s.rows].sort((a, b) => a.match_number - b.match_number).map((r) => (
                <li key={r.match_code} className="flex items-baseline gap-2 text-xs min-w-0">
                  <span className="shrink-0 w-7 text-right font-mono text-muted-foreground">#{r.match_number}</span>
                  <span className="truncate text-foreground">
                    {friendlySlotLabel(r.team1_label)} <span className="text-muted-foreground">v</span> {friendlySlotLabel(r.team2_label)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ))
      )}
    </div>
  );
}
