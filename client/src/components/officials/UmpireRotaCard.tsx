import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import { fromDateTimeInputValue, toDateTimeInputValue } from "@/lib/dates";
import {
  courtOptions,
  doubleBookedSlotIds,
  doubleBookingMessage,
  findDoubleBookings,
  groupSlotsByCourt,
  normaliseCourt,
  rotaCourtLabel,
  slotState,
  slotTimeLabel,
  suggestSlotTimes,
  validateSlot,
  type RotaSlot,
} from "@/lib/umpireRota";
import { courtKey } from "@/lib/matchView";
import {
  createRotaSlot,
  deleteRotaSlot,
  fetchTournamentCourtNumbers,
  fetchTournamentRota,
  updateRotaSlot,
} from "@/services/tournament/rota";

export interface RotaOfficial {
  user_id: string;
  role: string;
  user?: { full_name?: string | null } | null;
}

interface Draft {
  /** Slot being edited; null for a new one. */
  id: string | null;
  userId: string;
  court: string;
  start: string;
  end: string;
  note: string;
}

const inputCls =
  "w-full min-h-[44px] rounded-xl border border-border-strong bg-muted px-3 py-2 text-sm font-bold text-foreground outline-none focus:ring-2 focus:ring-primary/40";
const labelCls = "block text-[11px] font-black uppercase tracking-wider text-muted-foreground mb-1";

/**
 * Tournament Setup → Officials → Rota: who umpires which court, and when.
 * Managers add, edit and remove slots; each new slot notifies its official
 * (server trigger). Hidden until the rota migration is applied.
 */
export function UmpireRotaCard({
  tournamentId,
  officials,
  canManage,
  nameOf,
}: {
  tournamentId: string;
  officials: RotaOfficial[];
  canManage: boolean;
  /** Display name for a user id (officials first, then the player list). */
  nameOf: (userId: string | null) => string;
}) {
  const { session, profile } = useAuth();
  const { confirm } = useConfirm();
  const [available, setAvailable] = useState(true);
  const [slots, setSlots] = useState<RotaSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [courts, setCourts] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rota, courtNumbers] = await Promise.all([
        fetchTournamentRota(tournamentId),
        fetchTournamentCourtNumbers(tournamentId),
      ]);
      setAvailable(rota.available);
      setSlots(rota.slots);
      setCourts(courtOptions(courtNumbers));
      setLoadError(false);
    } catch (err) {
      console.error("Failed to load the umpire rota", err);
      setLoadError(true);
    } finally {
      setLoading(false);
      setNow(new Date());
    }
  }, [tournamentId]);

  useEffect(() => {
    load();
  }, [load]);

  // "Now" badges move on while the screen stays open.
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Umpires and referees can hold a slot; one entry per person.
  const choices = useMemo(() => {
    const seen = new Set<string>();
    return officials
      .filter((o) => o.role === "UMPIRE" || o.role === "REFEREE")
      .filter((o) => (seen.has(o.user_id) ? false : (seen.add(o.user_id), true)))
      .map((o) => ({ id: o.user_id, name: o.user?.full_name || nameOf(o.user_id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [officials, nameOf]);

  const bookings = useMemo(() => findDoubleBookings(slots), [slots]);
  const clashIds = useMemo(() => new Set(doubleBookedSlotIds(bookings)), [bookings]);
  const groups = useMemo(() => groupSlotsByCourt(slots), [slots]);

  if (!available) return null;

  const openNew = () => {
    const court = courts[0] ?? "";
    const times = suggestSlotTimes(slots, court, new Date());
    setDraft({
      id: null,
      userId: choices.length === 1 ? choices[0].id : "",
      court,
      start: toDateTimeInputValue(times.start),
      end: toDateTimeInputValue(times.end),
      note: "",
    });
  };

  const openEdit = (slot: RotaSlot) => {
    setDraft({
      id: slot.id,
      userId: slot.user_id ?? "",
      court: courtKey(slot.court) ?? "",
      start: toDateTimeInputValue(slot.start_time),
      end: toDateTimeInputValue(slot.end_time),
      note: slot.note ?? "",
    });
  };

  const changeStart = (value: string) => {
    setDraft((d) => {
      if (!d) return d;
      const start = fromDateTimeInputValue(value);
      const end = fromDateTimeInputValue(d.end);
      // Keep the slot's length sensible: an end before the new start moves to start + 2 h.
      if (start && (!end || end <= start)) {
        return { ...d, start: value, end: toDateTimeInputValue(new Date(start).getTime() + 2 * 60 * 60 * 1000) };
      }
      return { ...d, start: value };
    });
  };

  const save = async () => {
    if (!draft) return;
    const start = fromDateTimeInputValue(draft.start);
    const end = fromDateTimeInputValue(draft.end);
    const problem = validateSlot({ userId: draft.userId, start, end });
    if (problem) {
      toast.error(problem);
      return;
    }
    const input = {
      user_id: draft.userId,
      court: normaliseCourt(draft.court),
      start_time: start!,
      end_time: end!,
      note: draft.note.trim() || null,
    };
    setSaving(true);
    try {
      if (draft.id) {
        const saved = await updateRotaSlot(draft.id, input);
        setSlots((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
        toast.success("Slot updated");
      } else {
        const saved = await createRotaSlot(tournamentId, input, session?.user?.id ?? profile?.id ?? null);
        setSlots((prev) => [...prev, saved]);
        toast.success("Slot added", { description: `${nameOf(input.user_id)} gets a notification.` });
      }
      setDraft(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the slot");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (slot: RotaSlot) => {
    const ok = await confirm({
      title: "Remove this slot?",
      description: `${nameOf(slot.user_id)} on ${rotaCourtLabel(slot.court)}, ${slotTimeLabel(slot, now)}.`,
      confirmLabel: "Remove",
      confirmVariant: "danger",
    });
    if (!ok) return;
    setDeletingId(slot.id);
    try {
      await deleteRotaSlot(slot.id);
      setSlots((prev) => prev.filter((s) => s.id !== slot.id));
      if (draft?.id === slot.id) setDraft(null);
      toast.success("Slot removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the slot");
    } finally {
      setDeletingId(null);
    }
  };

  const draftCourtKey = draft ? courtKey(draft.court) : null;

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <div className="flex items-start gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
          <CalendarClock className="w-5 h-5 text-primary" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-black text-foreground">Umpire rota</h3>
          <p className="text-xs text-muted-foreground">
            Who umpires which court, and when (IST). Each official gets a notification for a new slot and sees it on their umpire screen.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-8 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading the rota" />
        </div>
      ) : loadError ? (
        <div className="mt-4 text-center">
          <p className="text-sm font-bold text-soft">Couldn't load the rota.</p>
          <button
            type="button"
            onClick={load}
            className="mt-2 min-h-[44px] px-4 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-black transition"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {bookings.length > 0 && (
            <div role="alert" className="rounded-xl border border-warning/40 bg-warning/10 p-3 space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs font-black text-warning">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden />
                Double-booked
              </p>
              {bookings.map((b) => (
                <p key={`${b.first.id}-${b.second.id}`} className="text-xs text-foreground leading-snug">
                  {doubleBookingMessage(b, nameOf(b.userId), now)}
                </p>
              ))}
            </div>
          )}

          {groups.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No slots yet.{canManage ? " Add one for each court and session." : ""}
            </p>
          ) : (
            groups.map((g) => (
              <section key={g.key ?? "any"} aria-label={g.label}>
                <h4 className="mb-1.5 text-xs font-black uppercase tracking-wider text-soft">
                  {g.label} <span className="font-bold text-muted-foreground">({g.slots.length})</span>
                </h4>
                <ol className="space-y-1.5 border-l-2 border-primary/30 pl-3">
                  {g.slots.map((slot) => {
                    const state = slotState(slot, now);
                    const clash = clashIds.has(slot.id);
                    return (
                      <li
                        key={slot.id}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
                          clash ? "border-warning/50 bg-warning/5" : "border-border bg-background/40"
                        } ${state === "past" ? "opacity-60" : ""}`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-bold text-muted-foreground">{slotTimeLabel(slot, now)}</p>
                          <p className="truncate text-sm font-black text-foreground">{nameOf(slot.user_id)}</p>
                          {slot.note && <p className="truncate text-[11px] text-muted-foreground">{slot.note}</p>}
                        </div>
                        {state === "running" && (
                          <span className="shrink-0 rounded-md bg-success/15 px-1.5 py-0.5 text-[10px] font-black uppercase text-success">Now</span>
                        )}
                        {clash && (
                          <span className="shrink-0 rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-black uppercase text-warning">Clash</span>
                        )}
                        {canManage && (
                          <div className="flex shrink-0 items-center">
                            <button
                              type="button"
                              onClick={() => openEdit(slot)}
                              aria-label={`Edit ${nameOf(slot.user_id)}'s slot`}
                              className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary transition"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => remove(slot)}
                              disabled={deletingId === slot.id}
                              aria-label={`Remove ${nameOf(slot.user_id)}'s slot`}
                              className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-danger/10 hover:text-danger transition disabled:opacity-50"
                            >
                              {deletingId === slot.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))
          )}

          {canManage && !draft && (
            choices.length === 0 ? (
              <p className="text-xs text-muted-foreground">Add umpires or referees above to put them on the rota.</p>
            ) : (
              <button
                type="button"
                onClick={openNew}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-primary/10 px-4 text-sm font-black text-primary hover:bg-primary/20 transition sm:w-auto"
              >
                <Plus className="w-4 h-4" aria-hidden /> Add slot
              </button>
            )
          )}

          {canManage && draft && (
            <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
              <p className="text-sm font-black text-foreground">{draft.id ? "Edit slot" : "New slot"}</p>
              <div>
                <label className={labelCls} htmlFor="rota-official">Official</label>
                <select
                  id="rota-official"
                  value={draft.userId}
                  onChange={(e) => setDraft({ ...draft, userId: e.target.value })}
                  className={inputCls}
                >
                  <option value="">Pick an umpire or referee…</option>
                  {choices.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                  {draft.userId && !choices.some((c) => c.id === draft.userId) && (
                    <option value={draft.userId}>{nameOf(draft.userId)} (no longer an official)</option>
                  )}
                </select>
              </div>
              <div>
                <span className={labelCls}>Court</span>
                <div className="flex flex-wrap gap-1.5">
                  {courts.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDraft({ ...draft, court: c })}
                      aria-pressed={draftCourtKey === c}
                      className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-black transition ${
                        draftCourtKey === c
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border-strong bg-card text-soft hover:border-primary/50"
                      }`}
                    >
                      {rotaCourtLabel(c)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, court: "" })}
                    aria-pressed={!draftCourtKey}
                    className={`min-h-[44px] rounded-xl border px-3 text-xs font-black transition ${
                      !draftCourtKey
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border-strong bg-card text-soft hover:border-primary/50"
                    }`}
                  >
                    Any court
                  </button>
                </div>
                <input
                  type="text"
                  value={draft.court}
                  onChange={(e) => setDraft({ ...draft, court: e.target.value })}
                  placeholder={courts.length ? "Or type a court, e.g. 3" : "Court, e.g. 1 or Main hall"}
                  aria-label="Court"
                  className={`${inputCls} mt-2`}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls} htmlFor="rota-start">Starts (IST)</label>
                  <input
                    id="rota-start"
                    type="datetime-local"
                    value={draft.start}
                    onChange={(e) => changeStart(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="rota-end">Ends (IST)</label>
                  <input
                    id="rota-end"
                    type="datetime-local"
                    value={draft.end}
                    onChange={(e) => setDraft({ ...draft, end: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls} htmlFor="rota-note">Note (optional)</label>
                <input
                  id="rota-note"
                  type="text"
                  value={draft.note}
                  maxLength={200}
                  onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                  placeholder="e.g. Quarter-finals, bring the spare shuttles"
                  className={inputCls}
                />
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  disabled={saving}
                  className="min-h-[44px] rounded-xl border border-border-strong px-4 text-sm font-bold text-soft hover:bg-muted transition disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground hover:bg-primary/90 transition disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
                  {draft.id ? "Save slot" : "Add slot"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
