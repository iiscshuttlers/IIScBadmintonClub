import { Link } from "wouter";
import { ChevronRight, Info } from "lucide-react";
import { tournamentInfoTeaser } from "@/lib/tournamentInfo";
import { tournamentPath } from "@/lib/tournamentRoutes";

/**
 * "You're in" companion on My entry: links the tournament info (reporting
 * time, rules, dress code…) once the player is entered. Nothing when the
 * organisers haven't filled any info.
 */
export function EntryInfoPointer({ tournament }: { tournament: { id: string; info?: unknown } }) {
  const teaser = tournamentInfoTeaser(tournament.info);
  if (!teaser) return null;
  return (
    <Link
      href={tournamentPath(tournament.id, "overview")}
      data-testid="entry-info-pointer"
      className="flex min-h-[44px] items-center gap-3 rounded-3xl border border-primary/30 bg-primary/5 px-4 py-3 hover:bg-primary/10"
    >
      <Info className="w-5 h-5 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1 text-sm text-foreground">
        <strong className="font-black">You're in. Before you play:</strong>{" "}
        <span className="text-soft">{teaser}.</span>
      </span>
      <span className="inline-flex shrink-0 items-center text-xs font-black text-primary">
        Tournament info <ChevronRight className="w-4 h-4" aria-hidden />
      </span>
    </Link>
  );
}
