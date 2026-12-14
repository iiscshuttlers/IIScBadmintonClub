import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Loader2, Star, X, Zap } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  CLUB_NIGHT_CATEGORIES,
  CLUB_NIGHT_CATEGORY_LABELS,
  DEFAULT_CLUB_NIGHT_CATEGORIES,
  defaultClubNightName,
} from "@/lib/clubNight";
import { createClubNight } from "./clubNightActions";
import { cn } from "@/lib/utils";

/** Path of the Club Night console. */
export const clubNightPath = (tournamentId: string) => `/tournaments/${encodeURIComponent(tournamentId)}/club-night`;

const inputCls =
  "min-h-[44px] w-full rounded-xl border border-border-strong bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary";

/**
 * "Start a Club Night": name, venue, categories (MS by default) and, for club
 * admins only, "Counts for rating". Creates today's tournament taking entries
 * in the app and opens the console.
 */
export function StartClubNightSheet({ open, onClose, defaultVenue }: { open: boolean; onClose: () => void; defaultVenue: string }) {
  const { session, isAdmin } = useAuth();
  const [, navigate] = useLocation();
  const [name, setName] = useState(() => defaultClubNightName());
  const [venue, setVenue] = useState(defaultVenue);
  const [cats, setCats] = useState<string[]>(DEFAULT_CLUB_NIGHT_CATEGORIES);
  const [rated, setRated] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(defaultClubNightName());
    setVenue((v) => v || defaultVenue);
    const t = window.setTimeout(() => nameRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const toggle = (c: string) => setCats((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  const valid = name.trim().length > 0 && venue.trim().length > 0 && cats.length > 0;

  const start = async () => {
    if (!session?.user?.id) {
      toast.error("Sign in to start a Club Night");
      return;
    }
    if (!valid) return;
    setBusy(true);
    try {
      const { id, flagged } = await createClubNight({ name, venue, categories: cats, countsForElo: rated }, { userId: session.user.id, isAdmin });
      if (!flagged) console.info("club_night column not in the database yet; created without the flag");
      toast.success("Club Night started. Show the QR code so players can join.");
      // Replace the open sheet's history entry, so Back from the console lands on My Tournaments.
      navigate(clubNightPath(id), { replace: true });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't start the Club Night");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-end justify-center bg-media/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="club-night-sheet-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-card p-5 shadow-xl sm:rounded-3xl"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 20px)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
            <Zap className="h-5 w-5 text-primary" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="club-night-sheet-title" className="text-lg font-black text-foreground">Start a Club Night</h2>
            <p className="text-xs text-muted-foreground">A quick knockout tonight: players join with a QR code, you make the draw on the spot.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-muted-foreground hover:bg-muted">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="space-y-4">
          <label className="block space-y-1 text-xs font-bold text-muted-foreground">
            Name
            <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={inputCls} />
          </label>
          <label className="block space-y-1 text-xs font-bold text-muted-foreground">
            Venue
            <input value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={120} placeholder="e.g. Gymkhana courts" className={inputCls} />
          </label>

          <fieldset className="space-y-2">
            <legend className="text-xs font-bold text-muted-foreground">Categories</legend>
            <div className="flex flex-wrap gap-2">
              {CLUB_NIGHT_CATEGORIES.map((c) => {
                const on = cats.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={on}
                    title={CLUB_NIGHT_CATEGORY_LABELS[c]}
                    onClick={() => toggle(c)}
                    className={cn(
                      "min-h-[44px] min-w-[56px] rounded-xl border px-3 text-sm font-black transition-colors",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-background text-soft",
                    )}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">Doubles players can join alone; you can pair them before the draw.</p>
          </fieldset>

          {isAdmin && (
            <label className={cn("flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border p-3", rated ? "border-warning/40 bg-warning/10" : "border-border")}>
              <input type="checkbox" checked={rated} onChange={(e) => setRated(e.target.checked)} className="h-5 w-5 accent-warning" />
              <Star className={cn("h-4 w-4 shrink-0", rated ? "text-gold" : "text-muted-foreground")} aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-bold text-foreground">Counts for rating</span>
                <span className="block text-xs text-muted-foreground">Results change players' ELO. Off for a casual night.</span>
              </span>
            </label>
          )}
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="min-h-[44px] rounded-xl px-4 text-sm font-bold text-muted-foreground">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void start()}
            disabled={busy || !valid}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-black text-primary-foreground shadow-lg shadow-primary/20 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Zap className="h-4 w-4" aria-hidden />}
            Start Club Night
          </button>
        </div>
      </div>
    </div>
  );
}
