import { Link } from "wouter";
import { Trophy } from "lucide-react";

/** Nothing live and no tournament picked: point to the Tournaments page. */
export function NoLiveTournament() {
  return (
    <div className="container mx-auto px-4 max-w-3xl mt-8 pb-10">
      <div className="text-center py-16 bg-card rounded-3xl border border-border shadow-sm mt-8">
        <div className="w-24 h-24 mx-auto bg-muted rounded-full flex items-center justify-center mb-4">
          <Trophy className="w-10 h-10 text-muted-foreground" />
        </div>
        <h3 className="text-xl font-black text-soft mb-2">
          No Live Tournament
        </h3>
        <p className="text-muted-foreground font-medium max-w-sm mx-auto">
          Nothing is being played right now. Past results and upcoming events are on the Tournaments page.
        </p>
        <Link
          href="/tournaments"
          className="mt-5 inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl bg-primary text-primary-foreground text-sm font-black"
        >
          <Trophy className="w-4 h-4" aria-hidden /> Browse tournaments
        </Link>
      </div>
    </div>
  );
}
