import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { istParts } from "@/lib/dates";

export interface PersonalMatch {
  id: string;
  tournament_id: string;
  tournament_name: string;
  tournament_year: number | null;
  category: string; // MS | WS | MD | WD | XD
  group: "Singles" | "Doubles" | "Mixed Doubles";
  round_name: string;
  score: string | null;
  won: boolean | null;
  status: string;
  partner_name: string | null;
  opponent_names: string[];
  scored_at: string | null;
  started_at: string | null;
  ended_at: string | null;
}

export interface MotionSummary {
  matchCount: number;
  totalSamples: number;
  avgMagnitude: number;
  peakMagnitude: number;
  idlePct: number;
  walkingPct: number;
  runningPct: number;
  smashSprintPct: number;
}

export interface MotionMatch {
  matchId: string;
  source: string;
  tournamentName: string;
  scoredAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  won: boolean | null;
  group: PersonalMatch["group"];
  sampleCount: number;
  avgMagnitude: number;
  maxMagnitude: number;
  idlePct: number;
  walkingPct: number;
  runningPct: number;
  smashSprintPct: number;
  workRate: number; // running_pct + smash_sprint_pct*2, a single "intensity" score
}

export interface SensorAnalytics {
  matchId: string;
  totalSwings: number;
  smashCount: number;
  clearCount: number;
  driveCount: number;
  netShotCount: number;
  avgSwingSpeed: number;
  maxSwingSpeed: number;
  lateralPct: number;
  forwardBackPct: number;
  verticalPct: number;
  fatigueIndex: number;
  firstHalfIntensity: number;
  secondHalfIntensity: number;
  accelStd: number;
  gyroStd: number;
  avgShotIntervalMs: number | null;
  fastestShotIntervalMs: number | null;
  directionChanges: number;
}

/** A tournament_matches row as selected below (players and tournament embedded). */
interface PersonalMatchRow {
  id: string;
  tournament_id: string;
  category: string;
  round_name: string;
  score: string | null;
  status: string;
  winner_side: number | null;
  scored_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  player1_id: string | null;
  player2_id: string | null;
  player3_id: string | null;
  player4_id: string | null;
  team1_label: string | null;
  team2_label: string | null;
  player1: { full_name: string } | null;
  player2: { full_name: string } | null;
  player3: { full_name: string } | null;
  player4: { full_name: string } | null;
  tournaments: { name: string; start_date: string | null } | null;
}

/** Row of the retired match_motion_stats table (no rows are loaded any more). */
interface MotionRow {
  match_id: string;
  match_source: string;
  created_at?: string | null;
  sample_count?: number | null;
  avg_magnitude?: number | null;
  max_magnitude?: number | null;
  idle_pct?: number | null;
  walking_pct?: number | null;
  running_pct?: number | null;
  smash_sprint_pct?: number | null;
}

/** Row of the retired match_sensor_analytics table (no rows are loaded any more). */
interface SensorRow {
  match_id: string;
  total_swings?: number | null;
  smash_count?: number | null;
  clear_count?: number | null;
  drive_count?: number | null;
  net_shot_count?: number | null;
  avg_swing_speed?: number | null;
  max_swing_speed?: number | null;
  lateral_pct?: number | null;
  forward_back_pct?: number | null;
  vertical_pct?: number | null;
  fatigue_index?: number | null;
  first_half_intensity?: number | null;
  second_half_intensity?: number | null;
  accel_std?: number | null;
  gyro_std?: number | null;
  avg_shot_interval_ms?: number | null;
  fastest_shot_interval_ms?: number | null;
  direction_changes?: number | null;
}

function categoryGroup(category?: string): PersonalMatch["group"] {
  const cat = (category || "").toUpperCase();
  if (cat === "MS" || cat === "WS" || cat.includes("SINGLES")) return "Singles";
  if (cat === "MD" || cat === "WD" || (cat.includes("DOUBLES") && !cat.includes("MIXED"))) return "Doubles";
  if (cat === "XD" || cat.includes("MIXED")) return "Mixed Doubles";
  return "Singles";
}

export function usePlayerPersonal(playerId: string | undefined) {
  return useQuery({
    queryKey: ["playerCareer", playerId],
    enabled: !!playerId,
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<{ matches: PersonalMatch[]; motion: MotionSummary | null; motionMatches: MotionMatch[]; sensorAnalytics: SensorAnalytics[] }> => {
      if (!playerId) return { matches: [], motion: null, motionMatches: [], sensorAnalytics: [] };

      const { data, error } = await supabase
        .from("tournament_matches")
        .select(
          "id, tournament_id, category, round_name, score, status, winner_side, scored_at, started_at, ended_at, " +
          "player1_id, player2_id, player3_id, player4_id, team1_label, team2_label, " +
          "player1:player1_id(full_name), player2:player2_id(full_name), player3:player3_id(full_name), player4:player4_id(full_name), " +
          "tournaments(name, start_date)"
        )
        .or(`player1_id.eq.${playerId},player2_id.eq.${playerId},player3_id.eq.${playerId},player4_id.eq.${playerId}`)
        .order("scored_at", { ascending: false });

      if (error) throw error;
      const rows = (data as unknown as PersonalMatchRow[]) || [];

      const matches: PersonalMatch[] = rows.map((m) => {
        const isTeam1 = m.player1_id === playerId || m.player3_id === playerId;
        const won = m.status === "completed" ? (isTeam1 ? m.winner_side === 1 : m.winner_side === 2) : null;

        const partner = isTeam1
          ? (m.player1_id === playerId ? m.player3 : m.player1)
          : (m.player2_id === playerId ? m.player4 : m.player2);

        const opponents = (isTeam1 ? [m.player2, m.player4] : [m.player1, m.player3])
          .filter(Boolean)
          .map((p) => p.full_name)
          .filter(Boolean);

        const startDate = m.tournaments?.start_date;

        return {
          id: m.id,
          tournament_id: m.tournament_id,
          tournament_name: m.tournaments?.name ?? "Tournament",
          tournament_year: startDate ? istParts(startDate)?.year ?? null : null,
          category: m.category,
          group: categoryGroup(m.category),
          round_name: m.round_name,
          score: m.score,
          won,
          status: m.status,
          partner_name: partner?.full_name ?? null,
          opponent_names: opponents,
          scored_at: m.scored_at,
          started_at: m.started_at,
          ended_at: m.ended_at,
        };
      });

      let motion: MotionSummary | null = null;
      let motionMatches: MotionMatch[] = [];
      let sensorAnalytics: SensorAnalytics[] = [];

      // Motion/sensor analytics tables (match_motion_stats, match_sensor_analytics)
      // were retired, so there is no phone/watch sensor data to load.
      const tMotionRows: MotionRow[] = [];
      const tSensorRows: SensorRow[] = [];
      const pMotionRows: MotionRow[] = [];
      const pSensorRows: SensorRow[] = [];

      const motionRows = [...tMotionRows, ...pMotionRows];
      const sensorRows = [...tSensorRows, ...pSensorRows];

      if (motionRows.length > 0) {
        const n = motionRows.length;
        const totalSamples = motionRows.reduce((s, r) => s + (r.sample_count || 0), 0);
        motion = {
          matchCount: n,
          totalSamples,
          avgMagnitude: motionRows.reduce((s, r) => s + (r.avg_magnitude || 0), 0) / n,
          peakMagnitude: Math.max(...motionRows.map((r) => r.max_magnitude || 0)),
          idlePct: motionRows.reduce((s, r) => s + (r.idle_pct || 0), 0) / n,
          walkingPct: motionRows.reduce((s, r) => s + (r.walking_pct || 0), 0) / n,
          runningPct: motionRows.reduce((s, r) => s + (r.running_pct || 0), 0) / n,
          smashSprintPct: motionRows.reduce((s, r) => s + (r.smash_sprint_pct || 0), 0) / n,
        };

        const byId = new Map(matches.map((m) => [m.id, m]));
        motionMatches = motionRows
          .map((r) => {
            const runningPct = r.running_pct || 0;
            const smashSprintPct = r.smash_sprint_pct || 0;
            
            const isPractice = r.match_source === "practice";
            let tournamentName = "Practice Session";
            let scoredAt = null;
            let startedAt: string | null = null;
            let endedAt: string | null = null;
            let won = null;
            let group: PersonalMatch["group"] = "Singles";

            if (isPractice) {
              scoredAt = r.created_at || new Date().toISOString();
            } else {
              const match = byId.get(r.match_id);
              if (!match) return null;
              tournamentName = match.tournament_name;
              scoredAt = match.scored_at;
              startedAt = match.started_at;
              endedAt = match.ended_at;
              won = match.won;
              group = match.group;
            }

            return {
              matchId: r.match_id,
              source: r.match_source,
              tournamentName,
              scoredAt,
              startedAt,
              endedAt,
              won,
              group,
              sampleCount: r.sample_count || 0,
              avgMagnitude: r.avg_magnitude || 0,
              maxMagnitude: r.max_magnitude || 0,
              idlePct: r.idle_pct || 0,
              walkingPct: r.walking_pct || 0,
              runningPct,
              smashSprintPct,
              workRate: runningPct + smashSprintPct * 2,
            } as MotionMatch;
          })
          .filter((m): m is MotionMatch => m !== null)
          .sort((a, b) => new Date(a.scoredAt || 0).getTime() - new Date(b.scoredAt || 0).getTime());
      }
      
      if (sensorRows && sensorRows.length > 0) {
         sensorAnalytics = sensorRows.map(r => ({
           matchId: r.match_id,
           totalSwings: r.total_swings || 0,
           smashCount: r.smash_count || 0,
           clearCount: r.clear_count || 0,
           driveCount: r.drive_count || 0,
           netShotCount: r.net_shot_count || 0,
           avgSwingSpeed: r.avg_swing_speed || 0,
           maxSwingSpeed: r.max_swing_speed || 0,
           lateralPct: r.lateral_pct || 0,
           forwardBackPct: r.forward_back_pct || 0,
           verticalPct: r.vertical_pct || 0,
           fatigueIndex: r.fatigue_index || 0,
           firstHalfIntensity: r.first_half_intensity || 0,
           secondHalfIntensity: r.second_half_intensity || 0,
           accelStd: r.accel_std || 0,
           gyroStd: r.gyro_std || 0,
           avgShotIntervalMs: r.avg_shot_interval_ms ?? null,
           fastestShotIntervalMs: r.fastest_shot_interval_ms ?? null,
           directionChanges: r.direction_changes || 0,
         }));
      }

      return { matches, motion, motionMatches, sensorAnalytics };
    },
  });
}
