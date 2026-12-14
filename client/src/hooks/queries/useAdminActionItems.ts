import { useQuery } from "@tanstack/react-query";
import { Preferences } from "@capacitor/preferences";
import { supabase } from "@/lib/supabase";
import { computeTournamentStatus } from "@/lib/tournaments";
import { buildAdminActionCards, countDelayedMatches, countScheduleConflicts, type AdminActionCard, type AdminQueues, type TournamentActionInput } from "@/lib/adminActions";
import { parseOfflineQueue } from "@/lib/umpire/offlineQueue";
import type { UnavailableCourtPeriod } from "@/lib/courtConflicts";
import { todayIST } from "@/lib/dates";

const OFFLINE_QUEUE_KEY = "umpire_offline_queue_v1"; // same key as useOfflineUmpireSync

async function countRows(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

/** A count that may fail on its own (a table missing on an older schema): null, never 0. */
async function maybeCount(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> {
  try {
    const { count, error } = await query;
    return error ? null : count ?? 0;
  } catch {
    return null;
  }
}

// Tables newer than the generated types are read through an untyped client.
const anyDb = supabase as unknown as { from: (t: string) => any };

async function adminQueues(now = new Date()): Promise<AdminQueues> {
  const since3d = new Date(now.getTime() - 3 * 86_400_000).toISOString();
  // Tournament start dates are IST calendar days.
  const weekAhead = todayIST(new Date(now.getTime() + 7 * 86_400_000));
  const today = todayIST(now);
  const head = { count: "exact", head: true } as const;
  const [pendingRegistrations, pendingClaims, unapprovedPlayers, newFeedback, openReports, failedDeliveries, drafts] = await Promise.all([
    maybeCount(anyDb.from("tournament_registrations").select("id", head).eq("status", "pending")),
    maybeCount(anyDb.from("player_claim_requests").select("id", head).eq("status", "pending")),
    maybeCount(supabase.from("players").select("id", head).eq("is_approved", false).eq("is_guest", false).is("deleted_at", null)),
    maybeCount(anyDb.from("user_feedback").select("id", head).eq("status", "new")),
    maybeCount(anyDb.from("user_reports").select("id", head).eq("status", "open")),
    maybeCount(anyDb.from("scheduled_notifications").select("id", head).eq("status", "failed").gte("created_at", since3d)),
    supabase
      .from("tournaments")
      .select("id, name, start_date")
      .eq("status", "draft")
      .gte("start_date", today)
      .lte("start_date", weekAhead)
      .then((r) => (r.error ? null : r.data), () => null),
  ]);
  return {
    pendingRegistrations,
    pendingClaims,
    unapprovedPlayers,
    newFeedback,
    openReports,
    failedDeliveries,
    draftsStartingSoon: drafts
      ? drafts.map((t) => ({
          id: t.id,
          name: t.name ?? "A tournament",
          days: Math.max(0, Math.round((Date.parse(String(t.start_date)) - Date.parse(today)) / 86_400_000)),
        }))
      : null,
  };
}

async function unsyncedOnThisDevice(): Promise<number | null> {
  try {
    const { value } = await Preferences.get({ key: OFFLINE_QUEUE_KEY });
    return parseOfflineQueue(value).length;
  } catch {
    return null;
  }
}

async function tournamentInputs(now = new Date()): Promise<TournamentActionInput[]> {
  // select("*"): policy columns (rest/duration/blackouts) may not exist on
  // every deployed schema yet; missing ones fall back to defaults.
  const { data: tournaments, error } = await supabase
    .from("tournaments")
    .select("*")
    .not("status", "in", "(draft,archived,deleted,completed)");
  if (error) throw error;
  const running = (tournaments ?? [])
    .map((t) => ({ ...t, lifecycle: computeTournamentStatus(t) }))
    .filter((t) => t.lifecycle === "active" || t.lifecycle === "upcoming");
  if (running.length === 0) return [];
  const ids = running.map((t) => t.id);

  const [{ data: officials, error: oErr }, { data: matches, error: mErr }] = await Promise.all([
    supabase.from("tournament_officials").select("tournament_id, role").in("tournament_id", ids).in("role", ["UMPIRE", "REFEREE"]),
    supabase.from("tournament_matches").select("*").in("tournament_id", ids).neq("status", "cancelled"),
  ]);
  if (oErr) throw oErr;
  if (mErr) throw mErr;

  return running.map((t) => {
    const mine = (matches ?? []).filter((m) => m.tournament_id === t.id);
    const conflicts = countScheduleConflicts(mine, {
      minRestMinutes: typeof t.min_rest_minutes === "number" ? t.min_rest_minutes : undefined,
      estimatedMinutes: typeof t.estimated_match_minutes === "number" ? t.estimated_match_minutes : undefined,
      unavailablePeriods: Array.isArray(t.unavailable_court_periods)
        ? (t.unavailable_court_periods as unknown as UnavailableCourtPeriod[])
        : [],
    });
    return {
      id: t.id,
      name: t.name ?? "Tournament",
      lifecycle: t.lifecycle,
      officialCount: (officials ?? []).filter((o) => o.tournament_id === t.id).length,
      hardConflicts: conflicts.hard,
      warningConflicts: conflicts.warning,
      delayedMatches: countDelayedMatches(mine, now),
    };
  });
}

/**
 * Current, server-derived admin to-dos. Refetches whenever the overview is
 * shown or the window regains focus, and realtime match changes invalidate it
 * through the "tournament_matches" prefix, so resolved items drop out.
 */
export function useAdminActionItems(enabled: boolean) {
  return useQuery({
    queryKey: ["tournament_matches", "admin-action-items"],
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: async (): Promise<AdminActionCard[]> => {
      const recentGuests = new Date(Date.now() - 14 * 86_400_000).toISOString();
      const [tournaments, guestIdentities, unsynced, queues] = await Promise.all([
        tournamentInputs(),
        // New guests only: genuine outside entrants stay guests for good, so
        // counting every guest kept this card up permanently.
        countRows(
          supabase.from("players").select("id", { count: "exact", head: true }).eq("is_guest", true).is("deleted_at", null).gte("created_at", recentGuests),
        ),
        unsyncedOnThisDevice(),
        adminQueues(),
      ]);
      // Plain array of plain objects: the query cache is persisted.
      return buildAdminActionCards({
        tournaments,
        guestIdentities,
        unsyncedOnThisDevice: unsynced,
        queues,
      });
    },
  });
}
