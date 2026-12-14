import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { currentYearIST } from "@/lib/dates";
import {
  countsForSeason,
  normalizeStandings,
  seasonYearOf,
  seasonYears,
  type SeasonStanding,
  type SeasonTournamentRow,
} from "@/lib/seasonRace";

/**
 * Season race data (migration 20261215180000). `season_standings` may not be
 * deployed yet and the generated types don't know it: it is called through
 * an untyped cast, and a missing function reads as "not available" (null),
 * so the Season view and the awards hide instead of erroring.
 * Plain arrays only: the query cache is persisted.
 */

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
// Bound: a bare `supabase.rpc` reference loses `this` and every call throws.
const rpc = supabase.rpc.bind(supabase) as unknown as UntypedRpc;

/** PostgREST "function not found" (PGRST202), or Postgres "undefined function". */
export function isMissingFunction(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message ?? "");
}

/** One season's standings; null when the season race isn't deployed yet. */
export async function fetchSeasonStandings(year: number): Promise<SeasonStanding[] | null> {
  const { data, error } = await rpc("season_standings", { p_year: year });
  if (error) {
    if (isMissingFunction(error)) return null;
    throw error;
  }
  return normalizeStandings(data);
}

export function useSeasonStandings(year: number | null, enabled = true) {
  return useQuery<SeasonStanding[] | null>({
    queryKey: ["season-standings", year],
    enabled: enabled && year != null,
    queryFn: () => fetchSeasonStandings(year!),
    staleTime: 10 * 60_000,
    retry: 1,
  });
}

/** Counting tournaments (no drafts: RLS and the status filter both hide them). */
async function fetchSeasonTournaments(): Promise<Array<SeasonTournamentRow & { id: string }>> {
  const { data, error } = await supabase
    .from("tournaments")
    .select("id, start_date, status, format_family")
    .in("status", ["active", "completed", "archived"])
    .not("start_date", "is", null);
  if (error) throw error;
  return (data ?? []) as Array<SeasonTournamentRow & { id: string }>;
}

/** Years the Season view offers: this year and every earlier year with a counting tournament. */
export function useSeasonYears(enabled = true) {
  return useQuery<number[]>({
    queryKey: ["season-years"],
    enabled,
    queryFn: async () => seasonYears(await fetchSeasonTournaments(), currentYearIST()),
    staleTime: 30 * 60_000,
    retry: 1,
  });
}

const PAGE = 1000;
const MAX_PAGES = 10;

/**
 * Player ids with a tournament match in any year before `year`, for Best
 * Newcomer. Cheapest correct read: `season_standings` once per earlier year
 * (a few small rows each, the club has played since 2024), plus the player
 * columns of earlier TEAM tournaments (which the standings leave out; there
 * are rarely any). Null when there is no earlier season or the season race
 * isn't deployed.
 */
export async function fetchEarlierSeasonPlayers(year: number): Promise<string[] | null> {
  const earlier = (await fetchSeasonTournaments()).filter((t) => {
    const y = seasonYearOf(t.start_date);
    return y != null && y < year;
  });
  if (earlier.length === 0) return null;

  const years = Array.from(new Set(earlier.filter(countsForSeason).map((t) => seasonYearOf(t.start_date)!)));
  const seasons = await Promise.all(years.map((y) => fetchSeasonStandings(y)));
  if (seasons.some((s) => s === null)) return null;
  const ids = new Set<string>();
  for (const s of seasons) for (const r of s ?? []) ids.add(r.player_id);

  const teamIds = earlier.filter((t) => (t.format_family ?? "").toUpperCase() === "TEAM").map((t) => t.id);
  if (teamIds.length) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, error } = await supabase
        .from("tournament_matches")
        .select("id, player1_id, player2_id, player3_id, player4_id")
        .in("tournament_id", teamIds)
        .order("id", { ascending: true })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) throw error;
      for (const m of data ?? []) {
        for (const id of [m.player1_id, m.player2_id, m.player3_id, m.player4_id]) if (id) ids.add(id);
      }
      if (!data || data.length < PAGE) break;
    }
  }
  return Array.from(ids).sort();
}

export function useEarlierSeasonPlayers(year: number, enabled = true) {
  return useQuery<string[] | null>({
    queryKey: ["season-earlier-players", year],
    enabled,
    queryFn: () => fetchEarlierSeasonPlayers(year),
    staleTime: 30 * 60_000,
    retry: 1,
  });
}
