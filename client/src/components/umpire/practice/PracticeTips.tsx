import { Lightbulb } from "lucide-react";
import { PRACTICE_TIPS } from "@/lib/umpirePractice";

/** The rules a new umpire needs on court, one card each. */
export function PracticeTips({ highlightId }: { highlightId?: string | null }) {
  return (
    <ul className="space-y-2.5" aria-label="Umpiring tips">
      {PRACTICE_TIPS.map((tip) => {
        const active = tip.id === highlightId;
        return (
          <li
            key={tip.id}
            className={`rounded-2xl border p-4 ${active ? "border-primary bg-primary/10" : "border-border bg-card"}`}
          >
            <h3 className="flex items-center gap-2 text-sm font-black text-foreground">
              <Lightbulb className={`w-4 h-4 shrink-0 ${active ? "text-primary" : "text-muted-foreground"}`} aria-hidden />
              {tip.title}
              {active && (
                <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-black uppercase text-primary">On the board now</span>
              )}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-soft">{tip.body}</p>
          </li>
        );
      })}
    </ul>
  );
}
