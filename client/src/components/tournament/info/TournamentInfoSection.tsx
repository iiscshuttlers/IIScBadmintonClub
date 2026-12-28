import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Info, Phone } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { tournamentInfoItems } from "@/lib/tournamentInfo";
import { isTournamentFinished } from "@/lib/tournamentContacts";
import { tournamentPath } from "@/lib/tournamentRoutes";
import { getTournamentContactsMode } from "@/services/tournament/tournaments";
import { TournamentQuestionsSection } from "./TournamentQuestionsSection";

interface TournamentInfoSectionProps {
  tournament: { id: string; status?: string | null; info?: unknown } | null | undefined;
}

/**
 * Overview tab: what players need to know before they turn up (reporting time,
 * rules, shuttle, late policy, dress code, notes), then questions to the
 * organisers with pinned answers. Empty fields are hidden; nothing filled
 * means no info card. Phone numbers aren't repeated here: when players can see
 * them, this points to the Schedule tab, where they already are.
 */
export function TournamentInfoSection({ tournament }: TournamentInfoSectionProps) {
  if (!tournament?.id) return null;
  return (
    <>
      <TournamentInfoCard tournament={tournament} />
      <TournamentQuestionsSection tournamentId={tournament.id} status={tournament.status ?? null} />
    </>
  );
}

function TournamentInfoCard({ tournament }: { tournament: { id: string; status?: string | null; info?: unknown } }) {
  const items = tournamentInfoItems(tournament.info);
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="tournament-info-heading"
      data-testid="tournament-info"
      className="bg-card rounded-3xl shadow-sm border border-border p-5 sm:p-6"
    >
      <h3 id="tournament-info-heading" className="flex items-center gap-2 text-lg font-black text-foreground">
        <span className="p-2 bg-primary/15 rounded-xl">
          <Info className="w-4 h-4 text-primary" aria-hidden />
        </span>
        Before you play
      </h3>
      <dl className="mt-4 space-y-4">
        {items.map((item) => (
          <div key={item.key}>
            <dt className="text-xs font-black uppercase tracking-wider text-muted-foreground">{item.label}</dt>
            <dd className="mt-1 text-sm text-foreground whitespace-pre-wrap break-words">{item.value}</dd>
          </div>
        ))}
      </dl>
      <ContactsPointer tournamentId={tournament.id} status={tournament.status ?? null} />
    </section>
  );
}

/** "Numbers are on the Schedule tab", only when the viewer can actually see them there. */
function ContactsPointer({ tournamentId, status }: { tournamentId: string; status: string | null }) {
  const { session } = useAuth();
  const live = !!session && !isTournamentFinished(status);
  const { data: mode } = useQuery({
    queryKey: ["tournament-contacts-mode", tournamentId],
    queryFn: () => getTournamentContactsMode(tournamentId),
    enabled: live,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  if (!live || mode !== "everyone") return null;
  return (
    <p className="mt-5 flex items-start gap-2 rounded-2xl bg-muted/60 p-3 text-xs text-soft">
      <Phone className="w-4 h-4 shrink-0 text-primary" aria-hidden />
      <span>
        Phone numbers for your opponents and the officials are on the{" "}
        <Link href={tournamentPath(tournamentId, "schedule")} className="font-bold text-primary underline-offset-2 hover:underline">
          Schedule
        </Link>{" "}
        tab, next to each of your matches.
      </span>
    </p>
  );
}
