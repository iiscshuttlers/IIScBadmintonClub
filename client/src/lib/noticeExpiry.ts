import { daysBetween, istDayKey, todayIST } from "@/lib/dates";

/**
 * Whether a notice still belongs on Home. Old notices stay in Club → News;
 * Home shows only what is current, so May's tournament notice doesn't sit
 * there in December.
 *
 *  - An announcement with an end (or event) date is current until that day.
 *  - Otherwise it is current for NOTICE_DAYS after its date.
 *  - Lost & found and buy & sell posts are current for POST_DAYS.
 */
export const NOTICE_DAYS = 21;
export const POST_DAYS = 30;

export interface NoticeDates {
  date?: string | number | null;
  startDate?: string | null;
  endDate?: string | null;
}

export function isCurrentNotice(n: NoticeDates, kind: "announcement" | "post", today: string = todayIST()): boolean {
  const lastDay = n.endDate || (kind === "announcement" ? n.startDate : null);
  if (lastDay) {
    const key = istDayKey(lastDay);
    if (key && key >= today) return true;
  }
  const posted = n.date != null && n.date !== "" ? istDayKey(n.date) : null;
  if (!posted) return false;
  return daysBetween(posted, today) <= (kind === "announcement" ? NOTICE_DAYS : POST_DAYS);
}
