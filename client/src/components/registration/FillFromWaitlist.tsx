/**
 * Organiser: fill a withdrawn entry's draw slot from the category's waitlist.
 * Shown under a withdrawal request in the Registration view once the draw is
 * made. One server call does it all (fill_withdrawn_slot, migration
 * 20261222130000): the waitlisted entry takes the slot, the draw shows the new
 * names, the withdrawn entry stays recorded as withdrawn and the incoming
 * player gets the usual registration alert (in-app, push and email).
 * Hidden until that migration is applied.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ListPlus } from "lucide-react";
import { useConfirm } from "@/contexts/ConfirmContext";
import { registrationKeys, useRegistrationMutation } from "@/hooks/useRegistration";
import { formatDate } from "@/lib/dates";
import {
  fetchWithdrawnSlotOptions, fillRefusalText, fillWithdrawnSlot, type FillResult, type WaitlistCandidate, type WithdrawnSlot,
} from "@/services/tournament/withdrawnSlots";
import { categoryLabel } from "./registrationText";

export const withdrawnSlotsKey = (tournamentId: string) => [...registrationKeys.all(tournamentId), "withdrawn-slots"] as const;

/** What to show for one withdrawal request: nothing, a note, or the candidates. */
export function slotView(slot: WithdrawnSlot | undefined): "hidden" | "empty" | "blocked" | "pick" {
  if (!slot) return "hidden";
  // Before the draw the waitlist moves up by itself when the entry is removed.
  if (slot.blocked === "no_draw" || slot.blocked === "entry_gone" || slot.blocked === "not_in_draw") return "hidden";
  if (slot.waitlist.length === 0) return "empty";
  if (slot.blocked) return "blocked";
  return "pick";
}

export function FillFromWaitlist({ tournamentId, requestId }: { tournamentId: string; requestId: string }) {
  const { data } = useQuery({
    queryKey: withdrawnSlotsKey(tournamentId),
    queryFn: () => fetchWithdrawnSlotOptions(tournamentId),
    staleTime: 30_000,
  });
  const [open, setOpen] = useState(false);
  const { confirm } = useConfirm();
  const fill = useRegistrationMutation(tournamentId, (waitlistId: string) => fillWithdrawnSlot(requestId, waitlistId));

  const slot = data?.available && Array.isArray(data.slots) ? data.slots.find((s) => s.request_id === requestId) : undefined;
  const view = slotView(slot);
  if (view === "hidden" || !slot) return null;
  const cat = categoryLabel(slot.category);

  if (view === "empty") {
    return <p className="mt-1 text-xs text-muted-foreground">No one is on the {cat} waitlist to take this place.</p>;
  }
  if (view === "blocked") {
    return <p className="mt-1 text-xs text-muted-foreground">{fillRefusalText(slot.blocked)}</p>;
  }

  const put = async (c: WaitlistCandidate) => {
    const leaving = slot.entry_name || "the withdrawn entry";
    const ok = await confirm({
      title: `Put ${c.name} into the draw?`,
      description:
        `${c.name} takes ${leaving}'s place in the ${cat} draw${slot.seed != null ? ` (seed ${slot.seed})` : ""}. ` +
        `${leaving} stays recorded as withdrawn. ${c.name} gets an alert in the app, by push and by email.` +
        (c.has_partner ? "" : " This entry has no partner yet."),
      confirmLabel: "Put into the draw",
    });
    if (!ok) return;
    fill.mutate(c.id, {
      onSuccess: (res: FillResult) => {
        if (res.status === "refused") return void toast.error(fillRefusalText(res.reason));
        toast.success(`${res.name} is in the ${cat} draw`);
        setOpen(false);
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : "Something went wrong"),
    });
  };

  return (
    <div className="mt-1 w-full" data-testid="fill-from-waitlist">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex min-h-[36px] items-center gap-1 text-xs font-bold text-primary"
      >
        <ListPlus className="h-3.5 w-3.5" aria-hidden /> Fill from the waitlist ({slot.waitlist.length})
      </button>
      {open && (
        <ol className="mt-1 divide-y divide-border rounded-2xl border border-border bg-muted/40 px-3" aria-label={`${cat} waitlist, oldest first`}>
          {slot.waitlist.map((c, i) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 text-sm text-foreground">
                <span className="font-semibold">{i + 1}. {c.name}</span>
                <span className="block text-[11px] text-muted-foreground">
                  Waiting since {formatDate(c.joined_at)}{c.has_partner ? "" : " · no partner yet"}
                </span>
              </span>
              <button
                type="button"
                disabled={fill.isPending}
                onClick={() => void put(c)}
                className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-black text-primary-foreground disabled:opacity-50"
              >
                Put into the draw
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
