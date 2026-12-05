/**
 * A category's draw as a printable sheet for the notice board: stages in play
 * order (Round 1, Repechage, Play-in, then the knockout), readable slots
 * ("Winner of Play-in #7"), court and time, and the result once known.
 */
import { friendlySlotLabel } from "./slotLabel";

export interface SheetMatch {
  category: string;
  round: number;
  round_name?: string | null;
  match_number: number;
  team1_label?: string | null;
  team2_label?: string | null;
  court_number?: string | null;
  scheduled_at?: string | null;
  status?: string | null;
  winner_side?: number | null;
  score?: string | null;
  sets_history?: string[] | null;
}

export const DRAW_SHEET_HEADER = ["Stage", "#", "Side 1", "Side 2", "Court · time", "Result"];

function court(c: string | null | undefined): string {
  if (!c) return "";
  const s = String(c).trim();
  return /^c/i.test(s) ? s.toUpperCase() : `C${s}`;
}

function when(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

function result(m: SheetMatch): string {
  const winner = m.winner_side === 1 ? m.team1_label : m.winner_side === 2 ? m.team2_label : null;
  if (m.status === "walkover") return winner ? `W/O: ${winner}` : "W/O";
  if (m.status === "cancelled") return "Cancelled";
  const games = m.sets_history?.length ? m.sets_history.join(", ") : m.score ?? "";
  if (winner) return games ? `${winner} (${games})` : winner;
  if (m.status === "in_progress" || m.status === "live") return games ? `Live ${games}` : "Live";
  return "";
}

/** [header, ...rows] for one category; the 3rd-place match (match 99) goes last. */
export function drawSheetRows(matches: SheetMatch[], category: string): string[][] {
  const rows = matches
    .filter((m) => m.category === category)
    .sort((a, b) => (a.match_number === 99 ? 1 : 0) - (b.match_number === 99 ? 1 : 0) || a.round - b.round || a.match_number - b.match_number)
    .map((m) => [
      m.round_name || `Round ${m.round}`,
      m.match_number === 99 ? "3rd" : String(m.match_number),
      friendlySlotLabel(m.team1_label) || "TBD",
      friendlySlotLabel(m.team2_label) || "TBD",
      [court(m.court_number), when(m.scheduled_at)].filter(Boolean).join(" · "),
      result(m),
    ]);
  return [DRAW_SHEET_HEADER, ...rows];
}
