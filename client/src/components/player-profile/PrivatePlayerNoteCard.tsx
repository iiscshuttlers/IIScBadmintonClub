import { useEffect, useRef, useState } from "react";
import { useSearch } from "wouter";
import { Lock, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useNavigationAuth } from "@/hooks/useNavigationAuth";
import { useMyNotes, useSaveMyNote } from "@/hooks/queries/usePlayerNotes";
import { NOTE_MAX_LENGTH, normaliseNoteBody, noteProblem } from "@/services/playerNotes";
import { useConfirm } from "@/contexts/ConfirmContext";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

/**
 * "Your private note" on another player's profile: what you want to remember
 * about them (how they play, what worked). Only the author can ever read it
 * (no admin access); hidden on your own profile and for signed-out visitors,
 * and until the database has the notes table.
 */
export function PrivatePlayerNoteCard({ playerId, playerName }: { playerId: string; playerName: string | null }) {
  const { myPlayerId } = useNavigationAuth();
  const search = useSearch();
  const { confirm } = useConfirm();
  const isOther = !!myPlayerId && myPlayerId !== playerId;
  const q = useMyNotes(isOther ? myPlayerId : null, [playerId]);
  const save = useSaveMyNote(myPlayerId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [expanded, setExpanded] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const openedFromLink = useRef(false);

  const note = q.data?.notes.find((n) => n.player_id === playerId) ?? null;
  const ready = isOther && q.isSuccess && q.data.available;
  const wantsEdit = new URLSearchParams(search).get("note") === "edit";

  // Arriving from a match page's "Edit" link: open the editor once, in view.
  useEffect(() => {
    if (!ready || !wantsEdit || openedFromLink.current) return;
    openedFromLink.current = true;
    setDraft(note?.body ?? "");
    setEditing(true);
    // Drop "?note=edit" so a reload or a shared link doesn't reopen the editor (the tab hash stays).
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.hash}`);
    requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [ready, wantsEdit, note?.body]);

  useEffect(() => {
    if (editing) textareaRef.current?.focus({ preventScroll: true });
  }, [editing]);

  if (!isOther) return null;
  if (q.isError) {
    return (
      <Shell sectionRef={sectionRef}>
        <p className="text-xs text-muted-foreground">
          Couldn't load your private note.{" "}
          <button type="button" onClick={() => void q.refetch()} className="font-bold text-primary underline underline-offset-2">
            Try again
          </button>
        </p>
      </Shell>
    );
  }
  if (!ready) return null;

  const firstName = (playerName ?? "").trim().split(/\s+/)[0] || "this player";
  const startEditing = () => {
    setDraft(note?.body ?? "");
    setEditing(true);
  };
  const problem = noteProblem(draft);
  const unchanged = normaliseNoteBody(draft) === (note?.body ?? "");

  const submit = (text: string, done: string) =>
    save.mutate(
      { playerId, text },
      {
        onSuccess: () => {
          setEditing(false);
          toast.success(done);
        },
        onError: (e) => toast.error(e.message || "Couldn't save your note"),
      },
    );

  const remove = async () => {
    const ok = await confirm({
      title: "Delete this note?",
      description: `Your private note on ${playerName ?? "this player"} will be gone for good.`,
      confirmLabel: "Delete",
      confirmVariant: "danger",
    });
    if (ok) submit("", "Note deleted");
  };

  return (
    <Shell sectionRef={sectionRef} onEdit={note && !editing ? startEditing : undefined}>
      {editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!problem && !unchanged) submit(draft, normaliseNoteBody(draft) ? "Note saved" : "Note deleted");
          }}
        >
          <label htmlFor={`private-note-${playerId}`} className="sr-only">
            Your private note on {playerName ?? "this player"}
          </label>
          <textarea
            id={`private-note-${playerId}`}
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={NOTE_MAX_LENGTH}
            rows={4}
            placeholder={`How does ${firstName} play? Strong backhand, slow to the net, serves short…`}
            className="w-full min-w-0 px-3 py-2.5 rounded-xl border border-border-strong bg-muted text-sm text-foreground outline-none focus:ring-2 focus:ring-ring resize-y"
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("text-[11px] tabular-nums mr-auto", problem ? "text-danger" : "text-muted-foreground")}>
              {problem ?? `${normaliseNoteBody(draft).length}/${NOTE_MAX_LENGTH}`}
            </span>
            {note && (
              <Button type="button" variant="ghost" size="sm" onClick={() => void remove()} disabled={save.isPending} className="text-danger hover:text-danger">
                <Trash2 className="w-4 h-4" aria-hidden /> Delete
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={save.isPending || !!problem || unchanged}>
              {save.isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
              Save
            </Button>
          </div>
        </form>
      ) : note ? (
        <div className="space-y-1">
          <p className={cn("text-sm text-soft whitespace-pre-wrap break-words", !expanded && "line-clamp-6")}>{note.body}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span>Updated {formatDate(note.updated_at)}</span>
            {note.body.length > 280 && (
              <button type="button" onClick={() => setExpanded((v) => !v)} className="font-bold text-primary">
                {expanded ? "Show less" : "Show all"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={startEditing}
          className="w-full flex items-center gap-2 rounded-xl border border-dashed border-border-strong px-3 py-2.5 text-left text-sm font-bold text-soft hover:border-primary hover:text-primary transition-colors"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden />
          <span className="min-w-0">Add a note on {firstName}</span>
        </button>
      )}
    </Shell>
  );
}

function Shell({
  sectionRef,
  onEdit,
  children,
}: {
  sectionRef: React.RefObject<HTMLElement | null>;
  onEdit?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pb-4">
      <section
        ref={sectionRef}
        aria-label="Your private note"
        data-testid="private-player-note"
        className="rounded-2xl border border-border bg-card p-4 space-y-2.5"
      >
        <div className="flex items-start gap-2">
          <Lock className="w-4 h-4 mt-0.5 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-black text-foreground">Your private note</h2>
            <p className="text-[11px] text-muted-foreground">Remember how they play and what worked against them. Only you can read this.</p>
          </div>
          {onEdit && (
            <Button type="button" variant="ghost" size="sm" onClick={onEdit} className="shrink-0">
              <Pencil className="w-4 h-4" aria-hidden /> Edit
            </Button>
          )}
        </div>
        {children}
      </section>
    </div>
  );
}
