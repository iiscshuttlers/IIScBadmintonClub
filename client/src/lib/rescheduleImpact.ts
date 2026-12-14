import { courtKey, courtLabel, type MatchView } from "@/lib/matchView";
import { formatDateTime } from "@/lib/dates";

/**
 * What else a reschedule touches, for the officials deciding it:
 *   - court: another match on the same court overlaps the new slot;
 *   - player: someone on this match plays another match too close to it
 *     (less than the tournament's minimum rest);
 *   - next-round: the match this one feeds would start before it's over;
 *   - earlier-round: a match that decides one side here may not be over.
 * Only unfinished matches are checked. Lengths are estimates.
 */

const MIN = 60_000;

export type ImpactKind = "court" | "player" | "next-round" | "earlier-round";

export interface ImpactItem {
  matchId: string;
  /** "MS QF · Asha vs Bala". */
  label: string;
  /** Start of the other match, as shown. */
  at: string | null;
  atMs: number | null;
  kinds: ImpactKind[];
  /** One plain sentence per reason. */
  reasons: string[];
}

export interface ImpactRules {
  minRestMinutes: number;
  matchMinutes: number;
}

export const DEFAULT_IMPACT_RULES: ImpactRules = { minRestMinutes: 15, matchMinutes: 30 };

function matchLabel(v: MatchView): string {
  const event = [v.discipline ?? v.categoryLabel, v.roundName].filter(Boolean).join(" ");
  return `${event} · ${v.sides[0].label} vs ${v.sides[1].label}`;
}

function when(ms: number): string {
  return formatDateTime(ms, { year: "never" });
}

const isOpen = (v: MatchView) => v.state === "scheduled" || v.state === "live" || v.state === "unscheduled";

export function rescheduleImpact(
  match: MatchView,
  proposedAt: string,
  court: string | null,
  others: MatchView[],
  rules: ImpactRules = DEFAULT_IMPACT_RULES,
): ImpactItem[] {
  const start = Date.parse(proposedAt);
  if (!Number.isFinite(start)) return [];
  const length = rules.matchMinutes * MIN;
  const rest = rules.minRestMinutes * MIN;
  const end = start + length;
  const newCourt = courtKey(court) ?? match.court;
  const myPlayers = new Set(match.sides.flatMap((s) => s.playerIds));

  const out = new Map<string, ImpactItem>();
  const add = (o: MatchView, oStart: number | null, kind: ImpactKind, reason: string) => {
    const item = out.get(o.id) ?? { matchId: o.id, label: matchLabel(o), at: oStart != null ? when(oStart) : null, atMs: oStart, kinds: [], reasons: [] };
    if (!item.kinds.includes(kind)) item.kinds.push(kind);
    item.reasons.push(reason);
    out.set(o.id, item);
  };

  for (const o of others) {
    if (o.id === match.id || !isOpen(o)) continue;
    const parsed = Date.parse(o.state === "live" ? o.startedAt ?? o.scheduledAt ?? "" : o.scheduledAt ?? "");
    const oStart = Number.isFinite(parsed) ? parsed : null;
    const oEnd = oStart != null ? oStart + length : null;

    if (oStart != null && oEnd != null && newCourt && o.court === newCourt && oStart < end && start < oEnd) {
      add(o, oStart, "court", `Also on ${courtLabel(newCourt)} at ${when(oStart)}.`);
    }

    if (oStart != null && oEnd != null) {
      const shared = o.sides.find((s) => s.playerIds.some((id) => myPlayers.has(id)));
      if (shared) {
        const gap = oStart >= start ? oStart - end : start - oEnd;
        if (gap < rest) {
          add(o, oStart, "player", `${shared.label} also play${shared.playerIds.length > 1 ? "" : "s"} at ${when(oStart)}, with less than ${rules.minRestMinutes} min rest.`);
        }
      }
    }

    if (match.nextMatchCode && o.matchCode && o.matchCode === match.nextMatchCode) {
      if (oStart == null) continue;
      if (oStart < end + rest) {
        add(o, oStart, "next-round", `The winner plays this next, at ${when(oStart)}; it would have to move too.`);
      }
    }

    if (match.matchCode && o.nextMatchCode === match.matchCode) {
      // A feeder that hasn't been played decides one side of this match.
      const feederEnd = oStart != null ? oStart + length : null;
      if (feederEnd == null) {
        add(o, null, "earlier-round", "This decides one side of the match and has no time yet.");
      } else if (feederEnd + rest > start) {
        add(o, oStart, "earlier-round", `This decides one side of the match and starts at ${when(oStart!)}; it may not be over in time.`);
      }
    }
  }

  return [...out.values()].sort((a, b) => (a.atMs ?? Infinity) - (b.atMs ?? Infinity));
}
