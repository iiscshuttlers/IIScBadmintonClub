import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, ChevronUp, HandHelping, Loader2, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { formatRelative } from "@/lib/dates";
import {
  acceptVolunteerOffer,
  declineVolunteerOffer,
  fetchTournamentVolunteerOffers,
  type VolunteerOffer,
} from "@/services/tournament/volunteers";

const ROLE_LABEL: Record<string, string> = { UMPIRE: "Umpire", REFEREE: "Referee" };

/**
 * Tournament Setup → Officials → Offers: members who offered to umpire or
 * referee from the tournament page. Accept adds them as an official (they're
 * notified by the official-added trigger); Decline sends a polite "enough
 * officials this time". Managers only; hidden until the sign-up migration
 * is applied.
 */
export function VolunteerOffersCard({
  tournamentId,
  canManage,
  onAccepted,
}: {
  tournamentId: string;
  canManage: boolean;
  /** Reload the officials list after someone was added. */
  onAccepted: () => void;
}) {
  const { profile, session } = useAuth();
  const [available, setAvailable] = useState(false);
  const [offers, setOffers] = useState<VolunteerOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showDecided, setShowDecided] = useState(false);

  const load = useCallback(async () => {
    if (!canManage) return;
    try {
      const res = await fetchTournamentVolunteerOffers(tournamentId);
      setAvailable(res.available);
      setOffers(res.offers);
    } catch (err) {
      // A failed read hides the card rather than claiming there are no offers.
      console.error("Failed to load official offers", err);
    } finally {
      setLoading(false);
    }
  }, [tournamentId, canManage]);

  useEffect(() => {
    load();
  }, [load]);

  if (!canManage || !available) return null;

  const deciderId = profile?.id ?? session?.user?.id ?? null;
  const pending = offers.filter((o) => o.status === "pending");
  const decided = offers.filter((o) => o.status !== "pending");

  const decide = async (offer: VolunteerOffer, accept: boolean) => {
    setBusyId(offer.id);
    try {
      if (accept) await acceptVolunteerOffer(offer, deciderId);
      else await declineVolunteerOffer(offer, deciderId);
      const name = offer.player?.full_name ?? "They";
      toast.success(
        accept ? `${name} is now ${offer.role === "REFEREE" ? "a referee" : "an umpire"}` : "Offer declined",
        { description: accept ? "They get a notification." : `${name} gets a thank-you note.` },
      );
      setOffers((prev) =>
        prev.map((o) => (o.id === offer.id ? { ...o, status: accept ? "accepted" : "declined", decided_by: deciderId } : o)),
      );
      if (accept) onAccepted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the offer");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <div className="flex items-start gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
          <HandHelping className="w-5 h-5 text-primary" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-black text-foreground">
            Offers to help {pending.length > 0 && <span className="text-primary">({pending.length})</span>}
          </h3>
          <p className="text-xs text-muted-foreground">
            Members offer to umpire or referee from the tournament page. Accepting adds them as an official.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-6 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading offers" />
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {pending.length === 0 && <p className="text-xs text-muted-foreground">No offers waiting.</p>}
          {pending.map((o) => (
            <div key={o.id} className="rounded-xl border border-border bg-background/40 p-3">
              <div className="flex items-start gap-3">
                {o.player?.avatar_url ? (
                  <img src={o.player.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-primary/15 text-primary flex items-center justify-center font-black text-xs shrink-0">
                    {(o.player?.full_name ?? "?").charAt(0)}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black text-foreground truncate">{o.player?.full_name ?? "A member"}</p>
                  <p className="text-[11px] font-bold text-muted-foreground">
                    {ROLE_LABEL[o.role] ?? o.role} · offered {formatRelative(o.created_at)}
                  </p>
                  {o.availability && <p className="mt-1 text-xs text-foreground">Available: {o.availability}</p>}
                  {o.note && <p className="mt-0.5 text-xs text-muted-foreground break-words">“{o.note}”</p>}
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => decide(o, false)}
                  disabled={busyId === o.id}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-strong text-sm font-bold text-soft hover:bg-muted transition disabled:opacity-50"
                >
                  <X className="w-4 h-4" aria-hidden /> Decline
                </button>
                <button
                  type="button"
                  onClick={() => decide(o, true)}
                  disabled={busyId === o.id}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-primary text-sm font-black text-primary-foreground hover:bg-primary/90 transition disabled:opacity-50"
                >
                  {busyId === o.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Check className="w-4 h-4" aria-hidden />} Accept
                </button>
              </div>
            </div>
          ))}

          {decided.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowDecided((v) => !v)}
                aria-expanded={showDecided}
                className="inline-flex min-h-[44px] items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground transition"
              >
                {showDecided ? <ChevronUp className="w-4 h-4" aria-hidden /> : <ChevronDown className="w-4 h-4" aria-hidden />}
                Answered ({decided.length})
              </button>
              {showDecided && (
                <ul className="space-y-1">
                  {decided.map((o) => (
                    <li key={o.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs">
                      <span className="min-w-0 flex-1 truncate font-bold text-foreground">{o.player?.full_name ?? "A member"}</span>
                      <span className="text-muted-foreground">{ROLE_LABEL[o.role] ?? o.role}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase ${
                          o.status === "accepted" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {o.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
