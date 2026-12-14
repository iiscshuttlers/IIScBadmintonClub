/**
 * Data for "Suggest seeds" (lib/seedSuggestions): the entered players'
 * ratings, and the decided finals and semi-finals of individual events.
 * Finals and semi-finals are few (3–5 tournaments a year), so they are read
 * for everyone and matched to the entries on the device; the 12-month
 * window is applied there too. Plain arrays and objects only.
 */
import { supabase } from "@/lib/supabase";
import type { PastMatch, PlayerRatings } from "@/lib/seedSuggestions";

export interface SeedSuggestionData {
  ratings: Record<string, PlayerRatings>;
  matches: PastMatch[];
}

type MatchRow = Omit<PastMatch, "tournament_name" | "date"> & {
  ended_at: string | null;
  scheduled_at: string | null;
  tournaments:
    | { name: string | null; start_date: string | null; end_date: string | null }
    | Array<{ name: string | null; start_date: string | null; end_date: string | null }>
    | null;
};

export async function fetchSeedSuggestionData(playerIds: Array<string | null | undefined>): Promise<SeedSuggestionData> {
  const ids = Array.from(new Set(playerIds.filter((id): id is string => !!id)));

  const [ratingsRes, matchesRes] = await Promise.all([
    ids.length
      ? supabase.from("players").select("id, elo_rating, singles_elo, doubles_elo, mixed_elo").in("id", ids)
      : Promise.resolve({ data: [] as Array<PlayerRatings & { id: string }>, error: null }),
    supabase
      .from("tournament_matches")
      .select(
        "tournament_id, category, round_name, match_code, status, winner_side, player1_id, player2_id, player3_id, player4_id, team1_label, team2_label, ended_at, scheduled_at, tournaments!inner(name, start_date, end_date, status)",
      )
      .in("status", ["completed", "walkover"])
      .is("tie_id", null)
      .not("winner_side", "is", null)
      // Finals and semi-finals ("Quarterfinal" also matches *final*; the lib drops it).
      .or("round_name.ilike.*final*,match_code.like.*\\_F\\_*,match_code.like.*\\_SF\\_*")
      .not("tournaments.status", "in", "(draft,cancelled,deleted)")
      .limit(2000),
  ]);
  if (ratingsRes.error) throw ratingsRes.error;
  if (matchesRes.error) throw matchesRes.error;

  const ratings: Record<string, PlayerRatings> = {};
  for (const r of (ratingsRes.data ?? []) as Array<PlayerRatings & { id: string }>) {
    ratings[r.id] = {
      elo_rating: r.elo_rating ?? null,
      singles_elo: r.singles_elo ?? null,
      doubles_elo: r.doubles_elo ?? null,
      mixed_elo: r.mixed_elo ?? null,
    };
  }

  const matches: PastMatch[] = ((matchesRes.data ?? []) as unknown as MatchRow[]).map((m) => {
    const t = Array.isArray(m.tournaments) ? m.tournaments[0] : m.tournaments;
    return {
      tournament_id: m.tournament_id,
      tournament_name: t?.name ?? "",
      date: m.ended_at ?? m.scheduled_at ?? t?.end_date ?? t?.start_date ?? null,
      category: m.category,
      round_name: m.round_name,
      match_code: m.match_code,
      status: m.status,
      winner_side: m.winner_side,
      player1_id: m.player1_id,
      player2_id: m.player2_id,
      player3_id: m.player3_id ?? null,
      player4_id: m.player4_id ?? null,
      team1_label: m.team1_label ?? null,
      team2_label: m.team2_label ?? null,
    };
  });

  return { ratings, matches };
}
