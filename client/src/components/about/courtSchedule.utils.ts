// Pure helpers + constants for the Court Schedule timeline.
import { formatTime } from "@/lib/dates";

// Operating Hours: 6:00 AM to 10:20 PM
export const DAY_START_MINUTES = 6 * 60; // 360 mins (6:00 AM)
export const DAY_END_MINUTES = 22 * 60 + 20; // 1340 mins (10:20 PM)
export const TOTAL_MINUTES = DAY_END_MINUTES - DAY_START_MINUTES; // 980 mins

// Court slot wall times (IST): "09:00" → "9 am", "13:00" → "1 pm", "22:20" → "10:20 pm".
export function formatTime12h(timeStr: string): string {
  if (!timeStr) return "";
  if (timeStr.toLowerCase().includes("am") || timeStr.toLowerCase().includes("pm")) {
    return timeStr;
  }
  const label = formatTime(timeStr);
  return label ? label.replace(":00 ", " ") : timeStr;
}

// Convert "09:30" to minutes-since-midnight (570).
export function timeStrToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
