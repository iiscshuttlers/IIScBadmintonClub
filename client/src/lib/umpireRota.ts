/**
 * Umpire rota: who umpires which court, and when (umpire_assignments rows
 * with tournament_id / court / note, migration 20261215180000 §6).
 *
 * Grouping slots by court, the double-booking check, the signed-in official's
 * own slots, the running slot and form checks. Pure: no React, no Supabase.
 * Courts are compared by courtKey ("1", "C1" and "Court 1" are one court).
 */
import { courtKey, courtLabel } from "@/lib/matchView";
import { addDays, formatDate, formatTime, istDayKey, istParts, istWallTime, toDate, todayIST, type DateInput } from "@/lib/dates";

export interface RotaSlot {
  id: string;
  tournament_id: string | null;
  user_id: string | null;
  /** As typed or picked: "1", "C1", "Court 1", "Main hall". Null: any court. */
  court: string | null;
  start_time: string | null;
  end_time: string | null;
  note: string | null;
}

type Times = Pick<RotaSlot, "start_time" | "end_time">;

const HOUR_MS = 60 * 60 * 1000;
/** Longest slot the form accepts. */
export const MAX_SLOT_HOURS = 12;

function ms(value: string | null | undefined): number | null {
  const d = toDate(value);
  return d ? d.getTime() : null;
}

function nowMs(now: DateInput): number {
  return toDate(now)?.getTime() ?? Date.now();
}

/** The court as stored: its key ("Court 2" → "2"), or null for "any court". */
export function normaliseCourt(input: string | null | undefined): string | null {
  return courtKey(input);
}

/** "Court 2", a named court as is, or "Any court". */
export function rotaCourtLabel(court: string | null | undefined): string {
  const key = courtKey(court);
  return key ? courtLabel(key) : "Any court";
}

/** Court keys used by a tournament's matches, numbered courts first in order. */
export function courtOptions(courtNumbers: readonly (string | null | undefined)[]): string[] {
  const keys = courtNumbers.map((c) => courtKey(c)).filter((k): k is string => !!k);
  return [...new Set(keys)].sort(compareCourtKeys);
}

function compareCourtKeys(a: string, b: string): number {
  const an = /^\d+$/.test(a);
  const bn = /^\d+$/.test(b);
  if (an && bn) return Number(a) - Number(b);
  if (an !== bn) return an ? -1 : 1;
  return a.localeCompare(b);
}

/** Two slots share some time (touching end to start is not an overlap). */
export function slotsOverlap(a: Times, b: Times): boolean {
  const as = ms(a.start_time);
  const ae = ms(a.end_time);
  const bs = ms(b.start_time);
  const be = ms(b.end_time);
  if (as === null || ae === null || bs === null || be === null) return false;
  return as < be && bs < ae;
}

function byStart(a: RotaSlot, b: RotaSlot): number {
  return (ms(a.start_time) ?? Infinity) - (ms(b.start_time) ?? Infinity) || a.id.localeCompare(b.id);
}

export interface DoubleBooking {
  userId: string;
  /** The earlier-starting slot. */
  first: RotaSlot;
  second: RotaSlot;
}

/** Every pair of slots that books the same official twice at once. */
export function findDoubleBookings(slots: readonly RotaSlot[]): DoubleBooking[] {
  const byUser: Record<string, RotaSlot[]> = {};
  for (const slot of slots) {
    if (!slot.user_id) continue;
    (byUser[slot.user_id] ??= []).push(slot);
  }
  const out: DoubleBooking[] = [];
  for (const [userId, list] of Object.entries(byUser)) {
    const sorted = [...list].sort(byStart);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        if (slotsOverlap(sorted[i], sorted[j])) out.push({ userId, first: sorted[i], second: sorted[j] });
      }
    }
  }
  return out;
}

/** Ids of the slots in any double booking. */
export function doubleBookedSlotIds(bookings: readonly DoubleBooking[]): string[] {
  return [...new Set(bookings.flatMap((b) => [b.first.id, b.second.id]))];
}

/** "Asha is on Court 1 and Court 2 at the same time (Today, 2:00 pm)." */
export function doubleBookingMessage(b: DoubleBooking, name: string, now: DateInput = new Date()): string {
  const overlapStart = Math.max(ms(b.first.start_time) ?? 0, ms(b.second.start_time) ?? 0);
  const a = rotaCourtLabel(b.first.court);
  const c = rotaCourtLabel(b.second.court);
  const where = a === c ? `booked twice on ${a}` : `on ${a} and ${c}`;
  return `${name} is ${where} at the same time (${dayLabel(new Date(overlapStart), now)}, ${formatTime(overlapStart)}).`;
}

function dayLabel(value: DateInput, now: DateInput): string {
  const day = istDayKey(value);
  const today = todayIST(toDate(now) ?? new Date());
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  return formatDate(value, { weekday: "short", year: "auto", now });
}

/** "Today, 2:00 pm – 4:00 pm" / "Sat, 5 Dec, 9:00 am – 1:00 pm". */
export function slotTimeLabel(slot: Times, now: DateInput = new Date()): string {
  if (!slot.start_time) return "Time not set";
  const start = formatTime(slot.start_time);
  let end = "";
  if (slot.end_time) {
    end = istDayKey(slot.end_time) === istDayKey(slot.start_time)
      ? formatTime(slot.end_time)
      : `${dayLabel(slot.end_time, now)}, ${formatTime(slot.end_time)}`;
  }
  return `${dayLabel(slot.start_time, now)}, ${start}${end ? ` – ${end}` : ""}`;
}

export type SlotState = "running" | "upcoming" | "past";

/**
 * Where a slot stands at `now`. A slot without an end runs to the end of its
 * start's IST day (the form always sets one; this is for odd rows).
 */
export function slotState(slot: Times, now: DateInput = new Date()): SlotState {
  const n = nowMs(now);
  const start = ms(slot.start_time);
  let end = ms(slot.end_time);
  if (end === null && start !== null) {
    const p = istParts(start)!;
    end = istWallTime(p.year, p.month, p.day + 1).getTime();
  }
  if (end !== null && end <= n) return "past";
  if (start !== null && start <= n) return "running";
  return "upcoming";
}

/** One official's running and upcoming slots, soonest first. */
export function upcomingSlotsFor<T extends RotaSlot>(
  slots: readonly T[],
  userIds: readonly string[],
  now: DateInput = new Date(),
): T[] {
  return slots
    .filter((s) => !!s.user_id && userIds.includes(s.user_id) && slotState(s, now) !== "past")
    .sort(byStart);
}

/** The slot running now with a court on it (the earliest started, if several). */
export function runningSlot<T extends RotaSlot>(slots: readonly T[], now: DateInput = new Date()): T | null {
  return [...slots].sort(byStart).find((s) => slotState(s, now) === "running" && !!courtKey(s.court)) ?? null;
}

export interface CourtGroup {
  /** courtKey, or null for slots on any court. */
  key: string | null;
  label: string;
  slots: RotaSlot[];
}

/** Slots per court (numbered courts in order, "Any court" last), each by start time. */
export function groupSlotsByCourt(slots: readonly RotaSlot[]): CourtGroup[] {
  const groups: Record<string, RotaSlot[]> = {};
  const ANY = "\u0000any";
  for (const slot of slots) {
    const key = courtKey(slot.court) ?? ANY;
    (groups[key] ??= []).push(slot);
  }
  const keys = Object.keys(groups).filter((k) => k !== ANY).sort(compareCourtKeys);
  if (groups[ANY]) keys.push(ANY);
  return keys.map((k) => ({
    key: k === ANY ? null : k,
    label: k === ANY ? "Any court" : courtLabel(k),
    slots: [...groups[k]].sort(byStart),
  }));
}

/** Form check for a slot; null when it can be saved. Times are ISO instants. */
export function validateSlot(input: { userId: string | null | undefined; start: string | null; end: string | null }): string | null {
  if (!input.userId) return "Pick an official";
  const start = ms(input.start);
  const end = ms(input.end);
  if (start === null) return "Pick a start time";
  if (end === null) return "Pick an end time";
  if (end <= start) return "The slot must end after it starts";
  if (end - start > MAX_SLOT_HOURS * HOUR_MS) return `A slot can be at most ${MAX_SLOT_HOURS} hours long`;
  return null;
}

/**
 * Times to pre-fill a new slot: straight after the last slot on that court if
 * it ends in the future, else from the next full hour (IST); two hours long.
 */
export function suggestSlotTimes(
  slots: readonly RotaSlot[],
  court: string | null | undefined,
  now: DateInput = new Date(),
): { start: string; end: string } {
  const n = nowMs(now);
  const key = courtKey(court);
  const lastEnd = slots
    .filter((s) => courtKey(s.court) === key)
    .map((s) => ms(s.end_time))
    .filter((t): t is number => t !== null && t > n)
    .sort((a, b) => b - a)[0];
  let start: number;
  if (lastEnd !== undefined) {
    start = lastEnd;
  } else {
    const p = istParts(n)!;
    start = istWallTime(p.year, p.month, p.day, p.hour + 1).getTime();
  }
  return { start: new Date(start).toISOString(), end: new Date(start + 2 * HOUR_MS).toISOString() };
}
