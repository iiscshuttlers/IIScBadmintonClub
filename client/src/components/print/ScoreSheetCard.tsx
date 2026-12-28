import type { ScoreSheet } from "@/lib/printSheets";

/**
 * One paper score sheet (half an A4 page): match details, both sides with
 * three game boxes each, the scoring and service reminders, and signature
 * lines. Theme tokens on screen; print.css in TournamentPrintPage turns the
 * print-out black on white.
 */
export function ScoreSheetCard({
  sheet,
  tournamentName,
  sponsorLine,
}: {
  sheet: ScoreSheet;
  tournamentName: string;
  /** "Supported by …" under the tournament name; omitted when there are no sponsors. */
  sponsorLine?: string;
}) {
  const facts: [string, string][] = [
    ["Match", sheet.code || "—"],
    ["Court", sheet.court || "____"],
    ["Time", sheet.time || "____"],
  ];
  return (
    <article className="print-sheet flex flex-col gap-2.5 rounded-2xl border border-border-strong bg-card p-4 text-foreground" aria-label={`Score sheet ${sheet.code}`}>
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-border-strong pb-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{tournamentName}</p>
          {sponsorLine && <p className="text-[10px] text-muted-foreground">{sponsorLine}</p>}
          <h3 className="text-base font-black leading-tight">
            {sheet.category || "Match"}
            {sheet.round ? <span className="font-bold text-soft"> · {sheet.round}</span> : null}
          </h3>
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-1">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{k}</dt>
              <dd className="font-black tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </header>

      <table className="w-full table-fixed border-collapse text-sm">
        <colgroup>
          <col />
          {Array.from({ length: sheet.games }, (_, i) => (
            <col key={i} className="w-14 sm:w-16" />
          ))}
          <col className="w-12" />
        </colgroup>
        <thead>
          <tr className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            <th className="py-1 text-left">Side</th>
            {Array.from({ length: sheet.games }, (_, i) => (
              <th key={i} className="py-1 text-center">Game {i + 1}</th>
            ))}
            <th className="py-1 text-center">Won</th>
          </tr>
        </thead>
        <tbody>
          {[sheet.side1, sheet.side2].map((side, i) => (
            <tr key={i}>
              <td className="border border-border-strong px-2 py-3 font-bold leading-snug break-words">{side}</td>
              {Array.from({ length: sheet.games }, (_, g) => (
                <td key={g} className="border border-border-strong" aria-label={`Game ${g + 1} score`} />
              ))}
              <td className="border border-border-strong" aria-label="Winner tick" />
            </tr>
          ))}
        </tbody>
      </table>

      <div className="space-y-1 text-xs text-soft">
        <p>{sheet.scoring}</p>
        <p>
          Toss winner picks to serve, to receive, or an end. First server ____________ First receiver ____________.
          Serve from the right when the server's score is even, from the left when it's odd.
        </p>
      </div>

      <footer className="mt-auto grid grid-cols-1 gap-3 pt-2 text-xs sm:grid-cols-3">
        {["Umpire signature", "Umpire name", "Finished at"].map((label) => (
          <div key={label} className="flex flex-col gap-1">
            <span className="h-7 border-b border-border-strong" aria-hidden />
            <span className="font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
          </div>
        ))}
      </footer>
    </article>
  );
}
