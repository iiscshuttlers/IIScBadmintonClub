import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { isUuid } from "@/lib/tournamentRoutes";
import { RECAP_MATCH_COLUMNS, type RecapMatchRow, type RecapTournament } from "@/lib/tournamentRecap";

/**
 * Data for "Your tournament" recap (/tournaments/:id/recap). Public reads
 * only (a signed-out visitor can open a shared ?player= recap). Plain
 * objects and arrays: the query cache is persisted.
 */

export interface RecapPlayer {
  id: string;
  full_name: string;
  avatar_url: string | null;
}

export interface TournamentRecapData {
  /** Null when the tournament doesn't exist or isn't visible (drafts). */
  tournament: RecapTournament | null;
  player: RecapPlayer | null;
  /** Every match of the tournament: finals and rounds are read from the whole draw. */
  rows: RecapMatchRow[];
}

const PAGE = 1000;
const MAX_PAGES = 5;

/** `p1.eq.X,p2.eq.X,…` for one player id (validated: it goes into a filter string). */
function playerFilter(playerId: string): string {
  return ["player1_id", "player2_id", "player3_id", "player4_id"].map((c) => `${c}.eq.${playerId}`).join(",");
}

async function fetchRecap(tournamentId: string, playerId: string): Promise<TournamentRecapData> {
  const [t, p] = await Promise.all([
    supabase
      .from("tournaments")
      .select("id, name, start_date, end_date, status, format_family")
      .eq("id", tournamentId)
      .neq("status", "deleted")
      .maybeSingle(),
    supabase.from("players").select("id, full_name, avatar_url").eq("id", playerId).maybeSingle(),
  ]);
  if (t.error) throw t.error;
  if (!t.data || t.data.status === "draft") return { tournament: null, player: null, rows: [] };
  const rows: RecapMatchRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await supabase
      .from("tournament_matches")
      .select(RECAP_MATCH_COLUMNS)
      .eq("tournament_id", tournamentId)
      .order("id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as RecapMatchRow[]));
    if (!data || data.length < PAGE) break;
  }
  const player = p.error || !p.data ? null : (p.data as RecapPlayer);
  return { tournament: t.data as RecapTournament, player, rows };
}

export function useTournamentRecap(tournamentId: string, playerId: string | null) {
  return useQuery<TournamentRecapData>({
    // Not under "tournament_matches": a live score anywhere shouldn't refetch a whole draw.
    queryKey: ["tournament-recap", tournamentId, playerId],
    enabled: isUuid(tournamentId) && !!playerId && isUuid(playerId),
    queryFn: () => fetchRecap(tournamentId, playerId!),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

/** Whether `playerId` has a match in the tournament (the Results tab's "Your recap" card). */
export function usePlayedInTournament(tournamentId: string | null | undefined, playerId: string | null | undefined) {
  const ok = isUuid(tournamentId) && isUuid(playerId);
  return useQuery<boolean>({
    queryKey: ["tournament-played", tournamentId, playerId],
    enabled: ok,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("tournament_matches")
        .select("id", { count: "exact", head: true })
        .eq("tournament_id", tournamentId!)
        .or(playerFilter(playerId!));
      if (error) return false;
      return (count ?? 0) > 0;
    },
    staleTime: 10 * 60_000,
  });
}

/** Of `tournamentIds`, the ones `playerId` played a match in (finished tournaments' recaps). */
export function usePlayedTournaments(playerId: string | null | undefined, tournamentIds: readonly string[]) {
  const ids = Array.from(new Set(tournamentIds.filter((id) => isUuid(id)))).sort();
  return useQuery<string[]>({
    queryKey: ["tournaments-played", playerId, ids],
    enabled: isUuid(playerId) && ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tournament_matches")
        .select("tournament_id")
        .in("tournament_id", ids)
        .or(playerFilter(playerId!))
        .limit(1000);
      if (error) return [];
      return Array.from(new Set((data ?? []).map((r) => r.tournament_id as string)));
    },
    staleTime: 10 * 60_000,
  });
}
