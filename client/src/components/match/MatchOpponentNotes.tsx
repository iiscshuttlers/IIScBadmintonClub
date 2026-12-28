import { Link } from "wouter";
import { Lock } from "lucide-react";
import type { MatchView } from "@/lib/matchView";
import { useMyNotes } from "@/hooks/queries/usePlayerNotes";
import { usePlayerNames } from "@/hooks/queries/usePlayerNames";
import { privateNoteEditPath } from "@/services/playerNotes";

/** The opponents' player ids when `myPlayerId` plays in the match, else []. */
export function opponentIdsFor(view: Pick<MatchView, "sides">, myPlayerId: string | null | undefined): string[] {
  if (!myPlayerId) return [];
  const mine = view.sides.findIndex((s) => s.playerIds.includes(myPlayerId));
  if (mine < 0) return [];
  const other = view.sides[mine === 0 ? 1 : 0];
  if (other.isBye) return [];
  return Array.from(new Set(other.playerIds.filter((id) => id && id !== myPlayerId)));
}

/**
 * On a match you play in: your private notes on your opponents (read-only,
 * with a link to edit each on their profile). Nothing for anyone else, for
 * signed-out viewers, or until the database has the notes table.
 */
export function MatchOpponentNotes({ view, myPlayerId }: { view: MatchView; myPlayerId: string | null | undefined }) {
  const opponents = opponentIdsFor(view, myPlayerId);
  const notes = useMyNotes(myPlayerId, opponents);
  const names = usePlayerNames(opponents);

  if (opponents.length === 0 || !notes.isSuccess || !notes.data.available) return null;

  const mine = view.sides.findIndex((s) => !!myPlayerId && s.playerIds.includes(myPlayerId));
  const otherLabel = view.sides[mine === 0 ? 1 : 0].label;
  const nameOf = (id: string) => names.data?.[id] ?? (opponents.length === 1 ? otherLabel : "Opponent");

  return (
    <section
      aria-label="Your notes on your opponents"
      data-testid="match-opponent-notes"
      className="bg-card rounded-3xl border border-border shadow-sm px-5 py-4"
    >
      <p className="flex items-center gap-2 text-sm font-black text-foreground">
        <Lock className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        {opponents.length === 1 ? "Your note on your opponent" : "Your notes on your opponents"}
      </p>
      <ul className="mt-2 space-y-3">
        {opponents.map((id) => {
          const note = notes.data.notes.find((n) => n.player_id === id);
          return (
            <li key={id} className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="min-w-0 truncate text-sm font-bold text-foreground">{nameOf(id)}</span>
                <Link
                  href={privateNoteEditPath(id)}
                  className="ml-auto shrink-0 inline-flex items-center min-h-[32px] text-xs font-black text-primary hover:underline underline-offset-2"
                  aria-label={note ? `Edit your note on ${nameOf(id)}` : `Add a note on ${nameOf(id)}`}
                >
                  {note ? "Edit" : "Add note"}
                </Link>
              </div>
              {note ? (
                <p className="text-xs text-soft whitespace-pre-wrap break-words line-clamp-4">{note.body}</p>
              ) : (
                <p className="text-xs text-muted-foreground">No note yet.</p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-muted-foreground">Only you can see these notes.</p>
    </section>
  );
}
