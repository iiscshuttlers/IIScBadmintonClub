import { fetchSiteData } from "@/lib/siteData";
import { supabase } from "@/lib/supabase";
import { formatDate, todayIST } from "@/lib/dates";

export interface FinalsWinner {
  category: string;
  winner: string;
  runnerUp: string;
}

/** Winner/runner-up per category from decided finals; undefined when none are decided. */
export function winnersFromFinals(
  matches: Array<{ category?: string | null; match_code?: string | null; round_name?: string | null; winner_side?: number | null; team1_label?: string | null; team2_label?: string | null }>,
): FinalsWinner[] | undefined {
  const finals = matches.filter(
    (m) => (m.round_name === "Final" || m.match_code?.includes("_F_")) && m.winner_side,
  );
  if (finals.length === 0) return undefined;
  return finals.map((m) => ({
    category: m.category ?? "",
    winner: (m.winner_side === 1 ? m.team1_label : m.team2_label) ?? "",
    runnerUp: (m.winner_side === 1 ? m.team2_label : m.team1_label) ?? "",
  }));
}

/** Match statuses that count as played in a live tournament's progress. */
const PLAYED_MATCH_STATUSES = ["completed", "walkover"];

/** Reads a PostgREST embedded `(count)` result, e.g. `[{ count: 54 }]`. */
const embeddedCount = (rel: unknown): number =>
  Array.isArray(rel) && rel.length > 0 ? Number((rel[0] as { count?: number })?.count ?? 0) : 0;

export async function getTournaments() {
  // Keep the embeds small: only decided finals (for the champions list) and
  // two match counts (for a live tournament's progress), not every match row.
  // `\_` keeps LIKE from treating the underscores in "_F_" as wildcards.
  const { data, error } = await supabase
    .from("tournaments")
    .select(
      "*, finals:tournament_matches(category, match_code, round_name, winner_side, team1_label, team2_label), match_total:tournament_matches(count), match_played:tournament_matches(count), tournament_participants(count)",
    )
    .neq("status", "deleted")
    .or("round_name.eq.Final,match_code.like.*\\_F\\_*", { referencedTable: "finals" })
    .not("finals.winner_side", "is", null)
    .in("match_played.status", PLAYED_MATCH_STATUSES)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching tournaments:", error);
    // Throw so pages can offer Retry instead of claiming there are no tournaments.
    throw error;
  }

  // Transform snake_case columns to camelCase to match the expected LiveTournament type
  return data.map((t) => {
    const tr = t as any;
    const status = computeTournamentStatus(tr);
    // Champions only for finished tournaments (date-completed ones included).
    const winners = status === "completed" || status === "archived"
      ? winnersFromFinals(tr.finals || [])
      : undefined;

    return {
      id: tr.id,
      slug: tr.slug || tr.id,
      name: tr.name,
      description: tr.description,
      startDate: tr.start_date,
      endDate: tr.end_date,
      status,
      venue: tr.venue,
      categories: tr.categories,
      created_at: tr.created_at,
      eligibility: tr.eligibility,
      form_url: tr.form_url,
      form_status: tr.form_status,
      form_close_date: tr.form_close_date,
      tournament_type: tr.tournament_type,
      format_family: tr.format_family,
      counts_for_elo: tr.counts_for_elo,
      bracket_format: tr.bracket_format,
      archived_at: tr.archived_at,
      created_by: tr.created_by,
      require_app_registration: tr.require_app_registration,
      participant_count: embeddedCount(tr.tournament_participants),
      match_total: embeddedCount(tr.match_total),
      match_played: embeddedCount(tr.match_played),
      winners,
    };
  });
}

/** Registration form states an admin can pick. */
export type FormStatus = "open" | "closing_soon" | "closed" | "disabled";

/** Automatically compute the logical status of a tournament based on today's date */
export function computeTournamentStatus(t: { status: string, start_date?: string | null, end_date?: string | null }): string {
  // Organiser decisions win: drafts, trash, archive and an early "Finish".
  if (["draft", "archived", "deleted", "completed"].includes(t.status)) return t.status;

  if (t.start_date) {
    // Today in IST, the club's calendar, whatever the device's zone.
    const todayStr = todayIST();
    const start = t.start_date;
    const end = t.end_date || t.start_date;

    // Gone live early (e.g. the evening before): live until its last day.
    if (t.status === "active") return todayStr > end ? "completed" : "active";
    if (todayStr < start) return "upcoming";
    if (todayStr <= end) return "active";
    return "completed";
  }

  return t.status;
}

/** Live right now by the shared rule above (what Home and the Tournaments page call "live"). */
export function isTournamentLive(t: { status: string, start_date?: string | null, end_date?: string | null }): boolean {
  return computeTournamentStatus(t) === "active";
}

/**
 * Generic, admin-editable config for the single "featured / upcoming tournament"
 * shown on the Events page. Stored in `site_data` under key `tournament_config`,
 * with a static fallback at `public/data/tournament.json`.
 */
export interface TournamentConfig {
  /** Whether the tournament tab/section is shown at all. */
  enabled: boolean;
  /** Short display name, e.g. "INVICTA 2026" or "Upcoming Tournament". */
  name: string;
  /** Tournament start date (YYYY-MM-DD) or "". */
  startDate: string;
  /** Tournament end / finals date (YYYY-MM-DD) or "". */
  endDate: string;
  /** Free-text label shown when no date range is set, e.g. "Not yet announced" / "Postponed". */
  datesLabel: string;
  venue: string;
  /** Free text, e.g. "MS · WS · MD · WD · XD" or "Team Event". */
  categories: string;
  eligibility: string;
  description: string;
  /** Microsoft Form (or any) registration link. */
  formUrl: string;
  formStatus: FormStatus;
  /** Date the registration form closes (YYYY-MM-DD) or "" — surfaced on the calendar. */
  formCloseDate: string;
}

export const DEFAULT_TOURNAMENT_CONFIG: TournamentConfig = {
  enabled: true,
  name: "Upcoming Tournament",
  startDate: "",
  endDate: "",
  datesLabel: "Not yet announced",
  venue: "Gymkhana Courts",
  categories: "Not yet announced",
  eligibility: "All IISc Members",
  description:
    "Details for the next tournament will be announced here soon. Stay tuned!",
  formUrl: "",
  formStatus: "disabled",
  formCloseDate: "",
};

/** Fetch the tournament config, merged over defaults so missing keys are safe. */
export async function fetchTournamentConfig(): Promise<TournamentConfig> {
  try {
    const data = await fetchSiteData<Partial<TournamentConfig>>(
      "tournament_config",
      "tournament.json",
    );
    return { ...DEFAULT_TOURNAMENT_CONFIG, ...(data || {}) };
  } catch {
    return DEFAULT_TOURNAMENT_CONFIG;
  }
}

/** Human-readable date(s) for the info card. */
export function tournamentDatesDisplay(c: TournamentConfig): string {
  const fmt = (d: string) => formatDate(d) || d;
  if (c.startDate && c.endDate) {
    if (c.startDate === c.endDate) return fmt(c.startDate);
    return `${fmt(c.startDate)} – ${fmt(c.endDate)}`;
  }
  if (c.startDate) return fmt(c.startDate);
  return c.datesLabel || "Not yet announced";
}
