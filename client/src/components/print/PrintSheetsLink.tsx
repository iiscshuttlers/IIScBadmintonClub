import { Link } from "wouter";
import { Printer } from "lucide-react";
import { todayIST } from "@/lib/dates";
import { printQuery } from "@/lib/printSheets";

/** "Print score sheets": the paper backup page for today's matches (IST). */
export function printSheetsPath(tournamentId: string, opts: { court?: string | null; day?: string | null } = {}): string {
  return `/tournaments/${encodeURIComponent(tournamentId)}/print${printQuery({ court: opts.court ?? null, day: opts.day === undefined ? todayIST() : opts.day })}`;
}

export function PrintSheetsLink({ tournamentId, court }: { tournamentId: string; court?: string | null }) {
  return (
    <Link
      href={printSheetsPath(tournamentId, { court })}
      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border-strong bg-card px-3 text-sm font-bold text-foreground"
    >
      <Printer className="h-4 w-4" aria-hidden /> Print score sheets
    </Link>
  );
}
