import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Json } from "@/lib/supabase-types-auto";
import { fetchSiteData } from "@/lib/siteData";
import { MATCH_VIEW_COLUMNS, type MatchRow } from "@/lib/matchView";
import {
  SEASON_AWARDS_KEY,
  parseSeasonAwardsStore,
  withSpiritPick,
  type SeasonAwardsStore,
  type SpiritPick,
} from "@/lib/seasonAwards";
import {
  isTeamFinalTie,
  tournamentsInYear,
  type SeedRow,
  type TeamFinalInput,
  type TournamentRow,
} from "@/lib/yearInReview";

/**
 * Raw data for the club's year in review (/club/review/:year). Plain arrays
 * only: the query cache is persisted to storage.
 *
 * Drafts, trashed and cancelled tournaments are filtered here by status, not
 * left to RLS (organisers and admins can read their drafts), and matches are
 * only read for the tournaments that remain.
 */

const PAGE = 1000;
const MAX_PAGES = 10;

export interface YearReviewData {
  tournaments: TournamentRow[];
  rows: MatchRow[];
  participants: SeedRow[];
  teamFinals: TeamFinalInput[];
}

async function pagedMatches(ids: string[]): Promise<MatchRow[]> {
  const rows: MatchRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await supabase
      .from("tournament_matches")
      .select(MATCH_VIEW_COLUMNS)
      .in("tournament_id", ids)
      .in("status", ["completed", "finished", "walkover"])
      .order("id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as MatchRow[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** Entries for seeds; a failure only loses the upsets block. */
async function seedRows(ids: string[]): Promise<SeedRow[]> {
  const rows: SeedRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await supabase
      .from("tournament_participants")
      .select("tournament_id, category, player_id, partner_id, seed")
      .in("tournament_id", ids)
      .order("id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) return rows;
    rows.push(...((data ?? []) as SeedRow[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** Winner and runner-up of each team event's final tie; a failure only loses those rows. */
async function teamFinals(ids: string[]): Promise<TeamFinalInput[]> {
  const { data: ties, error } = await supabase
    .from("tournament_ties")
    .select("tournament_id, round_name, tie_code, team_a_id, team_b_id, winner_team_id")
    .in("tournament_id", ids)
    .not("winner_team_id", "is", null);
  if (error || !ties?.length) return [];
  const finals = ties.filter((t) => isTeamFinalTie(t.round_name, t.tie_code));
  // One final per tournament: the "FINAL" tie when there is one.
  const byTournament = new Map<string, (typeof finals)[number]>();
  for (const t of finals) {
    const prev = byTournament.get(t.tournament_id);
    if (!prev || (t.tie_code ?? "").toUpperCase() === "FINAL") byTournament.set(t.tournament_id, t);
  }
  if (byTournament.size === 0) return [];
  const teamIds = Array.from(
    new Set(Array.from(byTournament.values()).flatMap((t) => [t.team_a_id, t.team_b_id]).filter((x): x is string => !!x)),
  );
  const { data: teams, error: teamError } = await supabase.from("tournament_teams").select("id, name").in("id", teamIds);
  if (teamError) return [];
  const nameOf: Record<string, string> = {};
  for (const team of teams ?? []) nameOf[team.id] = team.name;
  const out: TeamFinalInput[] = [];
  for (const t of byTournament.values()) {
    const winner = nameOf[t.winner_team_id ?? ""];
    if (!winner) continue;
    const loserId = t.winner_team_id === t.team_a_id ? t.team_b_id : t.team_a_id;
    out.push({ tournamentId: t.tournament_id, winner, runnerUp: loserId ? nameOf[loserId] ?? null : null });
  }
  return out;
}

async function fetchYearReview(year: number): Promise<YearReviewData> {
  const { data, error } = await supabase
    .from("tournaments")
    .select("id, name, start_date, end_date, status, year")
    .not("status", "in", "(draft,deleted,cancelled)");
  if (error) throw error;
  const tournaments = tournamentsInYear((data ?? []) as TournamentRow[], year);
  if (tournaments.length === 0) return { tournaments, rows: [], participants: [], teamFinals: [] };
  const ids = tournaments.map((t) => t.id);
  const [rows, participants, finals] = await Promise.all([pagedMatches(ids), seedRows(ids), teamFinals(ids)]);
  return { tournaments, rows, participants, teamFinals: finals };
}

export function useYearInReview(year: number) {
  return useQuery<YearReviewData>({
    // Not under "tournament_matches": a live score anywhere shouldn't refetch a whole year.
    queryKey: ["year-in-review", year],
    queryFn: () => fetchYearReview(year),
    staleTime: 10 * 60_000,
    retry: 1,
  });
}

// ── Season awards: the admin's Spirit pick (site_data "season_awards") ─────

const AWARDS_QUERY_KEY = ["site_data", SEASON_AWARDS_KEY] as const;

/** Every year's admin-chosen awards; {} when none are stored or the read fails. */
export function useSeasonAwardPicks() {
  return useQuery<SeasonAwardsStore>({
    queryKey: AWARDS_QUERY_KEY,
    queryFn: async () => {
      try {
        return parseSeasonAwardsStore(await fetchSiteData<unknown>(SEASON_AWARDS_KEY, null));
      } catch {
        // No row yet (or Supabase unreachable): no Spirit award to show.
        return {};
      }
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Sets (or with null, removes) one year's Spirit award. Reads the stored
 * value first so other years are never overwritten by a stale copy; a failed
 * read stops the save. Admins only (site_data is admin-write under RLS).
 */
export function useSaveSpiritAward() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ year, pick }: { year: number; pick: SpiritPick | null }) => {
      const { data, error } = await supabase.from("site_data").select("value").eq("key", SEASON_AWARDS_KEY).maybeSingle();
      if (error) throw error;
      const next = withSpiritPick(parseSeasonAwardsStore(data?.value ?? null), year, pick);
      const { error: saveError } = await supabase
        .from("site_data")
        .upsert({ key: SEASON_AWARDS_KEY, value: next as unknown as Json, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (saveError) throw saveError;
      return next;
    },
    onSuccess: (next) => queryClient.setQueryData(AWARDS_QUERY_KEY, next),
  });
}
