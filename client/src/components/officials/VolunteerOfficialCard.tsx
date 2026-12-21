import { useEffect, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Flag, Gavel, GraduationCap, HandHelping, Loader2, Pencil, Undo2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import { computeTournamentStatus } from "@/lib/tournaments";
import { fetchUserTournamentRoles } from "@/services/tournament/officials";
import {
  fetchMyVolunteerOffer,
  offerToOfficiate,
  updateVolunteerOffer,
  withdrawVolunteerOffer,
  type VolunteerOffer,
  type VolunteerRole,
} from "@/services/tournament/volunteers";

/** Tournament statuses that take offers (the server refuses the rest). */
const CLOSED = ["draft", "deleted", "completed", "archived"];

function takesOfficialOffers(t: { status?: string | null; start_date?: string | null; end_date?: string | null } | null | undefined): boolean {
  if (!t?.status || CLOSED.includes(t.status)) return false;
  return !CLOSED.includes(computeTournamentStatus({ status: t.status, start_date: t.start_date, end_date: t.end_date }));
}

const ROLES: { key: VolunteerRole; label: string; desc: string; icon: typeof Flag }[] = [
  { key: "UMPIRE", label: "Umpire", desc: "Score matches on court", icon: Flag },
  { key: "REFEREE", label: "Referee", desc: "Oversee courts and settle disputes", icon: Gavel },
];

const inputCls =
  "w-full min-h-[44px] rounded-xl border border-border-strong bg-muted px-3 py-2 text-sm font-bold text-foreground outline-none focus:ring-2 focus:ring-primary/40";

/**
 * Tournament overview: "Help as an umpire or referee". Signed-in members who
 * aren't officials of a tournament that is open (not a draft or finished)
 * offer their time; the organisers accept or decline in Setup → Officials.
 * Hidden until the sign-up migration is applied.
 */
export function VolunteerOfficialCard({
  tournament,
}: {
  tournament: { id: string; status?: string | null; start_date?: string | null; end_date?: string | null; created_by?: string | null };
}) {
  const { session, profile, isAdmin } = useAuth();
  const { confirm } = useConfirm();
  const playerId = profile?.id ?? null;
  const open = takesOfficialOffers(tournament);
  const myIds = [session?.user?.id, profile?.id].filter(Boolean) as string[];
  const isCreator = !!tournament.created_by && myIds.includes(tournament.created_by);
  // Club admins already run every tournament: offering to help would only add
  // an offer the organisers have to decline.
  const hidden = !open || !playerId || isCreator || isAdmin;

  const [state, setState] = useState<{ loaded: boolean; available: boolean; isOfficial: boolean; offer: VolunteerOffer | null }>({
    loaded: false,
    available: false,
    isOfficial: false,
    offer: null,
  });
  const [editing, setEditing] = useState(false);
  const [role, setRole] = useState<VolunteerRole>("UMPIRE");
  const [availability, setAvailability] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (hidden || !playerId) return;
    let cancelled = false;
    // Officials are stored under the login id or the player id (they differ
    // for some members), so check both.
    const ids = [...new Set([playerId, session?.user?.id].filter(Boolean) as string[])];
    Promise.all([
      fetchMyVolunteerOffer(tournament.id, playerId),
      Promise.all(ids.map((id) => fetchUserTournamentRoles(tournament.id, id).catch(() => [] as string[]))),
    ])
      .then(([mine, roleLists]) => {
        if (cancelled) return;
        setState({ loaded: true, available: mine.available, isOfficial: roleLists.some((r) => r.length > 0), offer: mine.offer });
      })
      .catch(() => {
        if (!cancelled) setState((s) => ({ ...s, loaded: true, available: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [hidden, playerId, session?.user?.id, tournament.id]);

  if (hidden || !playerId || !state.loaded || !state.available || state.isOfficial) return null;

  const offer = state.offer;

  const startForm = () => {
    setRole(offer?.role ?? "UMPIRE");
    setAvailability(offer?.availability ?? "");
    setNote(offer?.note ?? "");
    setEditing(true);
  };

  const submit = async () => {
    const input = { role, availability: availability.trim() || null, note: note.trim() || null };
    if (!input.availability) {
      toast.error("Say when you're free, e.g. Sat 2–5 pm");
      return;
    }
    setBusy(true);
    try {
      const saved = offer
        ? await updateVolunteerOffer(offer.id, input)
        : await offerToOfficiate(tournament.id, playerId, input);
      setState((s) => ({ ...s, offer: saved }));
      setEditing(false);
      toast.success(offer ? "Offer updated" : "Thanks! Your offer was sent", {
        description: offer ? undefined : "The organisers will accept or decline it. You'll get a notification.",
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send your offer");
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    if (!offer) return;
    const ok = await confirm({
      title: "Withdraw your offer?",
      description: "The organisers won't see it any more. You can offer again later.",
      confirmLabel: "Withdraw",
      confirmVariant: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await withdrawVolunteerOffer(offer.id);
      setState((s) => ({ ...s, offer: null }));
      toast.success("Offer withdrawn");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not withdraw your offer");
    } finally {
      setBusy(false);
    }
  };

  const roleLabel = (r: string) => (r === "REFEREE" ? "Referee" : "Umpire");

  return (
    <section
      aria-labelledby="volunteer-official-title"
      className="bg-card rounded-3xl shadow-sm border border-border p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
          <HandHelping className="w-5 h-5 text-primary" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 id="volunteer-official-title" className="text-base font-black text-foreground">
            Help as an umpire or referee
          </h3>
          <p className="text-xs text-muted-foreground">
            Tournaments run on volunteers. Offer your time and the organisers will get back to you.
          </p>
        </div>
      </div>

      {editing ? (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Role">
            {ROLES.map((r) => {
              const Icon = r.icon;
              const active = role === r.key;
              return (
                <button
                  key={r.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setRole(r.key)}
                  className={`flex min-h-[44px] items-start gap-2 rounded-xl border p-3 text-left transition ${
                    active ? "border-primary bg-primary/10" : "border-border hover:border-border-strong"
                  }`}
                >
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${active ? "text-primary" : "text-muted-foreground"}`} aria-hidden />
                  <span className="min-w-0">
                    <span className={`block text-sm font-black ${active ? "text-primary" : "text-soft"}`}>{r.label}</span>
                    <span className="block text-[11px] leading-tight text-muted-foreground">{r.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div>
            <label htmlFor="volunteer-availability" className="mb-1 block text-[11px] font-black uppercase tracking-wider text-muted-foreground">
              When are you free?
            </label>
            <input
              id="volunteer-availability"
              type="text"
              value={availability}
              maxLength={200}
              onChange={(e) => setAvailability(e.target.value)}
              placeholder="e.g. Sat 2–5 pm, all of Sunday"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="volunteer-note" className="mb-1 block text-[11px] font-black uppercase tracking-wider text-muted-foreground">
              Note (optional)
            </label>
            <textarea
              id="volunteer-note"
              value={note}
              maxLength={500}
              rows={2}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. I've umpired club nights before"
              className={`${inputCls} resize-none`}
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setEditing(false)}
              disabled={busy}
              className="min-h-[44px] rounded-xl border border-border-strong px-4 text-sm font-bold text-soft hover:bg-muted transition disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground hover:bg-primary/90 transition disabled:opacity-50"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
              {offer ? "Save changes" : "Send offer"}
            </button>
          </div>
        </div>
      ) : offer ? (
        <div className="mt-4 space-y-3">
          <div
            className={`rounded-xl border p-3 ${
              offer.status === "accepted"
                ? "border-success/40 bg-success/10"
                : offer.status === "declined"
                  ? "border-border bg-muted/50"
                  : "border-warning/40 bg-warning/10"
            }`}
          >
            <p
              className={`text-xs font-black uppercase tracking-wider ${
                offer.status === "accepted" ? "text-success" : offer.status === "declined" ? "text-muted-foreground" : "text-warning"
              }`}
            >
              {offer.status === "accepted" ? "Accepted" : offer.status === "declined" ? "Not needed this time" : "Offer sent"}
            </p>
            <p className="mt-1 text-sm font-bold text-foreground">
              {roleLabel(offer.role)}
              {offer.availability ? ` · ${offer.availability}` : ""}
            </p>
            {offer.note && <p className="mt-0.5 text-xs text-muted-foreground break-words">{offer.note}</p>}
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {offer.status === "pending"
                ? "Waiting for the organisers. You'll get a notification when they answer."
                : offer.status === "declined"
                  ? "Thanks for offering. The organisers have enough officials this time."
                  : "Thanks for helping."}
            </p>
          </div>
          {offer.status === "pending" && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={startForm}
                disabled={busy}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-strong text-sm font-bold text-soft hover:bg-muted transition disabled:opacity-50"
              >
                <Pencil className="w-4 h-4" aria-hidden /> Edit
              </button>
              <button
                type="button"
                onClick={withdraw}
                disabled={busy}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-danger/40 text-sm font-bold text-danger hover:bg-danger/10 transition disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Undo2 className="w-4 h-4" aria-hidden />} Withdraw
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={startForm}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground hover:bg-primary/90 transition"
          >
            <HandHelping className="w-4 h-4" aria-hidden /> Offer to help
          </button>
          <Link
            href="/umpire?practice=1"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold text-primary hover:bg-primary/10 transition"
          >
            <GraduationCap className="w-4 h-4" aria-hidden /> New to umpiring? Practise first
          </Link>
        </div>
      )}
    </section>
  );
}
