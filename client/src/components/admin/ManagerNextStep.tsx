import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, CircleAlert, Radio, FileText } from "lucide-react";
import { verifyTournamentReadiness } from "@/services/tournament/tournaments";
import type { Tournament } from "@/types/tournament";

export type ManagerPhase = "before" | "today" | "after";

/** Which phase a tournament is in: drafts are being set up, live ones run today, the rest are wrapped up. */
export function phaseOf(status: string | null | undefined): ManagerPhase {
  if (status === "active") return "today";
  if (status === "completed" || status === "archived") return "after";
  return "before";
}

/** The tab an organiser most likely wants when they open a tournament. */
export function defaultTabFor(status: string | null | undefined): "setup" | "today" | "wrapup" {
  const phase = phaseOf(status);
  return phase === "today" ? "today" : phase === "after" ? "wrapup" : "setup";
}

/**
 * One line at the top of the Manager saying what to do next, with a button
 * that opens the right tab. For a draft it is the first thing the server's
 * go-live check (verify_tournament_readiness) still refuses.
 */
export function ManagerNextStep({
  tournament,
  activeTab,
  onGo,
}: {
  tournament: Tournament;
  activeTab: string;
  onGo: (tab: string) => void;
}) {
  const phase = phaseOf(tournament.status);
  const readiness = useQuery({
    queryKey: ["manager_next_step", tournament.id, tournament.status],
    enabled: phase === "before",
    staleTime: 30_000,
    queryFn: () => verifyTournamentReadiness(tournament.id, "start_play"),
  });

  let tone = "border-border bg-card";
  let icon = <ArrowRight className="h-4 w-4 text-primary" aria-hidden />;
  let text: string;
  let action: { label: string; tab: string } | null = null;

  if (phase === "today") {
    tone = "border-success/40 bg-success/10";
    icon = <Radio className="h-4 w-4 text-success" aria-hidden />;
    text = "Live now: courts, calls, check-in and messages are on Today.";
    action = activeTab === "today" ? null : { label: "Open Today", tab: "today" };
  } else if (phase === "after") {
    icon = <FileText className="h-4 w-4 text-primary" aria-hidden />;
    text = tournament.status === "archived"
      ? "Archived. The report and results stay on Wrap-up."
      : "Finished: download the report, then archive it from Wrap-up.";
    action = activeTab === "wrapup" ? null : { label: "Open Wrap-up", tab: "wrapup" };
  } else if (readiness.isLoading) {
    text = "Checking what's left before going live…";
  } else if (readiness.isError || !readiness.data) {
    text = "Couldn't check what's left before going live.";
  } else if (readiness.data.allowed) {
    tone = "border-success/40 bg-success/10";
    icon = <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />;
    text = readiness.data.warnings.length
      ? `Ready to go live (${readiness.data.warnings.length} thing${readiness.data.warnings.length === 1 ? "" : "s"} worth a look). Go live from Setup.`
      : "Ready to go live. Go live from Setup.";
    action = activeTab === "setup" ? null : { label: "Open Setup", tab: "setup" };
  } else {
    const first = readiness.data.blockers[0];
    const more = readiness.data.blockers.length - 1;
    tone = "border-warning/40 bg-warning/10";
    icon = <CircleAlert className="h-4 w-4 text-warning" aria-hidden />;
    text = `Next: ${first.message}${more > 0 ? ` (+${more} more before going live)` : ""}`;
    action = first.fix_tab ? { label: "Fix", tab: first.fix_tab } : null;
  }

  return (
    <div className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 ${tone}`} role="status" data-testid="manager-next-step">
      <span className="shrink-0">{icon}</span>
      <p className="min-w-0 flex-1 text-sm font-bold text-foreground">{text}</p>
      {action && (
        <button
          type="button"
          onClick={() => onGo(action!.tab)}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl bg-primary px-3 text-xs font-black text-primary-foreground"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
