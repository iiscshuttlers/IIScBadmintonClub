import { CHEER_KINDS, cheersLabel, shortCount, sideTotal, type SideCheers } from "@/lib/cheers";
import { cn } from "@/lib/utils";

/**
 * One side's cheers as a quiet "👏 12 🔥 3" for scoreboards. Nothing when the
 * side has none, so a screen without cheers looks exactly as before.
 */
export function CheerCounts({ counts, className }: { counts: SideCheers | null | undefined; className?: string }) {
  if (!counts || sideTotal(counts) === 0) return null;
  return (
    <span
      className={cn("inline-flex items-center gap-2 tabular-nums text-muted-foreground", className)}
      role="img"
      aria-label={`Cheers: ${cheersLabel(counts)}`}
      data-testid="cheer-counts"
    >
      {CHEER_KINDS.map(({ kind, emoji }) =>
        counts[kind] > 0 ? (
          <span key={kind} className="inline-flex items-center gap-0.5">
            <span aria-hidden>{emoji}</span>
            <span aria-hidden className="font-bold">{shortCount(counts[kind])}</span>
          </span>
        ) : null,
      )}
    </span>
  );
}
