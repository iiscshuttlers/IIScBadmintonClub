import { PARTICIPANT_PUBLIC_COLUMNS, PLAYER_PUBLIC_COLUMNS } from "@/lib/playerColumns";
import { fileDateStamp, generatedAtLabel } from "@/lib/dates";

/**
 * "Download my data" (Settings): one JSON file with what belongs to the
 * signed-in member. Everything is read with the member's own session, so
 * row-level security applies as everywhere else in the app, and every read is
 * also filtered to their own ids: a table that lets members read other rows
 * (entries, matches) still only contributes theirs. Columns are listed, never
 * `*`, so other players' contact details are never asked for; other players
 * appear only as ids and names.
 *
 * The checklist is what deleting an account removes (the players row and
 * everything that cascades from it, push tokens, the login).
 *
 * Tables that aren't on the server yet (not-yet-applied migrations) are left
 * out quietly; tables members can't read are listed under "notIncluded", and
 * reads that fail for another reason under "couldNotRead".
 */

export type DbError = { message: string; code?: string } | null;

export type ReadFilter =
  | { kind: "eq"; column: string; value: string }
  | { kind: "in"; column: string; values: string[] }
  | { kind: "or"; expression: string };

export interface TableRead {
  table: string;
  columns: string;
  filter: ReadFilter;
  order?: { column: string; ascending: boolean };
  /** Inclusive row range of one page. */
  range: [number, number];
}

export type TableReader = (read: TableRead) => Promise<{ data: unknown[] | null; error: DbError }>;

export interface OwnPrivateDetails {
  email: string | null;
  iisc_email: string | null;
  contact_number: string | null;
  sr_number: string | null;
}

export interface MyDataDeps {
  /** The login (auth.users) id. Some tables key rows by it, others by the player id. */
  authUserId: string;
  /** The member's player id (AuthContext profile.id); can differ from the login id. */
  playerId: string;
  read: TableReader;
  /** The member's own contact details (get_my_player_private), or null. */
  fetchOwnPrivate: () => Promise<OwnPrivateDetails | null>;
  now?: Date;
}

/** Codes for "not on this server yet": the section is skipped. */
const NOT_APPLIED = new Set(["PGRST200", "PGRST202", "PGRST205", "42P01", "42883", "42703"]);
/** Codes for "members can't read this": listed as not included. */
const NOT_READABLE = new Set(["42501", "PGRST301"]);

const PAGE = 1000;
const MAX_PAGES = 20;

type Group = "profile" | "tournamentEntries" | "matches" | "notifications" | "followsAndAlerts" | "privateNotes" | "other";

interface Source {
  group: Group;
  key: string;
  /** What it is, for notIncluded / couldNotRead lines. */
  label: string;
  table: string;
  columns: string;
  filter: ReadFilter;
  order?: { column: string; ascending: boolean };
  /** Single row (the profile). */
  single?: boolean;
}

function uniq(ids: Array<string | null | undefined>): string[] {
  return Array.from(new Set(ids.filter((x): x is string => !!x)));
}

/** Every source, for this member. Exported for tests and the "what's included" check. */
export function myDataSources(authUserId: string, playerId: string): Source[] {
  const P = playerId;
  const ids = uniq([playerId, authUserId]);
  const anyOf = (...cols: string[]): ReadFilter => ({ kind: "or", expression: cols.map((c) => `${c}.eq.${P}`).join(",") });
  const byPlayer = (column = "player_id"): ReadFilter => ({ kind: "eq", column, value: P });
  const byLogin = (column = "user_id"): ReadFilter => ({ kind: "in", column, values: ids });
  const newest = { column: "created_at", ascending: false };

  return [
    { group: "profile", key: "profile", label: "Your profile", table: "players", columns: PLAYER_PUBLIC_COLUMNS, filter: { kind: "eq", column: "id", value: P }, single: true },

    { group: "tournamentEntries", key: "entries", label: "Tournament entries", table: "tournament_participants", columns: PARTICIPANT_PUBLIC_COLUMNS, filter: anyOf("player_id", "partner_id"), order: newest },
    { group: "tournamentEntries", key: "registrations", label: "Registration forms", table: "tournament_registrations", columns: "id, tournament_id, categories, partner_names, status, message, created_at, reviewed_at", filter: byLogin("player_id"), order: newest },
    { group: "tournamentEntries", key: "waitlist", label: "Waitlist places", table: "tournament_waitlist", columns: "id, tournament_id, category, player_id, partner_id, created_at", filter: anyOf("player_id", "partner_id"), order: newest },
    { group: "tournamentEntries", key: "partnerRequests", label: "Partner requests", table: "tournament_partner_requests", columns: "id, tournament_id, category, from_player_id, to_player_id, status, created_at, responded_at", filter: anyOf("from_player_id", "to_player_id"), order: newest },
    { group: "tournamentEntries", key: "withdrawalRequests", label: "Withdrawal requests", table: "tournament_withdrawal_requests", columns: "id, tournament_id, category, participant_id, reason, status, created_at, resolved_at", filter: { kind: "or", expression: `requested_by.in.(${ids.join(",")}),player_ids.cs.{${P}}` }, order: newest },
    { group: "tournamentEntries", key: "entryClaims", label: "Entry linking requests", table: "tournament_entry_claims", columns: "id, tournament_id, participant_id, role, status, created_at, decided_at", filter: byPlayer(), order: newest },
    { group: "tournamentEntries", key: "teamMemberships", label: "Team memberships", table: "tournament_team_members", columns: "id, tournament_id, team_id, role, status, created_at, responded_at", filter: byPlayer(), order: newest },
    { group: "tournamentEntries", key: "checkins", label: "Venue check-ins", table: "tournament_checkins", columns: "tournament_id, state, checked_in_at, here_since, break_until, expires_at, updated_at", filter: byPlayer() },
    { group: "tournamentEntries", key: "officialRoles", label: "Official roles", table: "tournament_officials", columns: "id, tournament_id, role, created_at", filter: byLogin(), order: newest },
    { group: "tournamentEntries", key: "officialOffers", label: "Offers to officiate", table: "tournament_official_volunteers", columns: "id, tournament_id, role, availability, note, status, created_at, decided_at", filter: byPlayer(), order: newest },
    { group: "tournamentEntries", key: "umpireRota", label: "Umpire rota slots", table: "umpire_assignments", columns: "id, tournament_match_id, match_id, start_time, end_time, created_at", filter: byLogin(), order: newest },

    { group: "matches", key: "matches", label: "Your matches", table: "tournament_matches", columns: "id, tournament_id, tournaments(name), category, round_name, match_code, status, scheduled_at, ended_at, court_number, team1_label, team2_label, player1_id, player3_id, player2_id, player4_id, score, sets_history, winner_side", filter: anyOf("player1_id", "player2_id", "player3_id", "player4_id"), order: newest },
    { group: "matches", key: "ratingChanges", label: "Rating changes", table: "elo_calculation_logs", columns: "category, previous_elo, new_elo, elo_change, expected_score, actual_score, match_uuid, created_at", filter: byPlayer(), order: newest },
    { group: "matches", key: "rankingHistory", label: "Ranking history", table: "ranking_snapshots", columns: "snapshot_date, list, rank, rating, created_at", filter: byPlayer(), order: { column: "snapshot_date", ascending: false } },
    { group: "matches", key: "achievements", label: "Achievements", table: "player_achievements", columns: "achievement_id, earned_at", filter: byPlayer() },
    { group: "matches", key: "certificates", label: "Certificates", table: "certificates", columns: "id, tournament_id, tournament_name, category, placement, achievement, event_date, issued_at, code", filter: byLogin() },

    { group: "notifications", key: "notifications", label: "Notifications", table: "notifications", columns: "id, title, message, type, link, is_read, created_at", filter: byLogin(), order: newest },

    { group: "followsAndAlerts", key: "followedPlayers", label: "Players you follow", table: "user_player_subscriptions", columns: "player_id, notify_before_mins, notify_match_call, notify_result, notify_schedule_change, is_muted, created_at", filter: byLogin() },
    { group: "followsAndAlerts", key: "followedTournaments", label: "Tournaments you follow", table: "user_tournament_subscriptions", columns: "tournament_id, notify_match_call, notify_result, notify_schedule_change, is_muted, created_at", filter: byLogin() },
    { group: "followsAndAlerts", key: "matchAlerts", label: "Match alerts", table: "user_match_notifications", columns: "match_id, notify_before_mins, created_at", filter: byLogin() },
    { group: "followsAndAlerts", key: "matchReminders", label: "Match reminders", table: "match_reminders", columns: "match_id, remind_before_mins, sent_at, created_at", filter: byLogin() },
    { group: "followsAndAlerts", key: "galleryAlbumAlerts", label: "Gallery album alerts", table: "gallery_album_subscriptions", columns: "album, subscribed, created_at, updated_at", filter: byLogin() },
    { group: "followsAndAlerts", key: "lineupWatches", label: "Team line-ups you watch", table: "tie_lineup_watchers", columns: "tie_id, created_at", filter: byLogin() },
    // Devices and the calendar link are secrets: dates only, never the token.
    { group: "followsAndAlerts", key: "pushDevices", label: "Phones with push alerts", table: "user_push_tokens", columns: "platform, created_at, updated_at", filter: byLogin() },
    { group: "followsAndAlerts", key: "calendarLink", label: "Calendar link", table: "calendar_feed_tokens", columns: "created_at", filter: byPlayer() },

    { group: "privateNotes", key: "privateNotes", label: "Private notes", table: "private_player_notes", columns: "player_id, body, created_at, updated_at", filter: byPlayer("author_id"), order: { column: "updated_at", ascending: false } },

    { group: "other", key: "availability", label: "Availability", table: "player_availability", columns: "available_until, note, updated_at", filter: byPlayer() },
    { group: "other", key: "lostAndFoundPosts", label: "Lost & found posts", table: "find_lost_posts", columns: "id, type, title, description, location, contact, image_url, image_urls, resolved, claimed_at, remarks, created_at, updated_at", filter: byLogin("author_id"), order: newest },
    { group: "other", key: "bracketPredictions", label: "Bracket predictions", table: "bracket_predictions", columns: "tournament_id, category, picks, updated_at", filter: byLogin() },
    { group: "other", key: "tournamentFeedback", label: "Tournament ratings", table: "tournament_feedback", columns: "tournament_id, rating, tags, comment, created_at, updated_at", filter: byLogin() },
    { group: "other", key: "appFeedback", label: "App feedback", table: "user_feedback", columns: "feedback_type, message, status, created_at", filter: byLogin(), order: newest },
    { group: "other", key: "blockedPlayers", label: "Blocked players", table: "user_blocks", columns: "blocked_id, created_at", filter: byLogin("blocker_id") },
    { group: "other", key: "reportsYouMade", label: "Reports you made", table: "user_reports", columns: "reported_player_id, reason, details, status, created_at", filter: byLogin("reporter_id"), order: newest },
    { group: "other", key: "endorsementsGiven", label: "Endorsements you gave", table: "player_endorsements", columns: "endorsed_player_id, category, trait, created_at", filter: byLogin("endorser_id") },
    // Who endorsed you is the other person's choice: what and when only.
    { group: "other", key: "endorsementsReceived", label: "Endorsements you received", table: "player_endorsements", columns: "category, trait, created_at", filter: byPlayer("endorsed_player_id") },
  ];
}

/** Things members own that this file can't contain, and where they are. */
export const NOT_IN_FILE: readonly string[] = [
  "Reschedule requests and wrong-score reports you sent: the tournament's organisers hold them; they're shown on the match page.",
  "Photos and videos in the club gallery: they stay in the gallery.",
  "Push-alert phone tokens and your private calendar link are secrets: only their dates are included.",
];

export interface MyDataExport {
  about: {
    app: string;
    generatedAt: string;
    playerId: string;
    accountId: string;
    explanation: string;
  };
  profile: Record<string, unknown> | null;
  alertPreferences: Record<string, unknown>;
  tournamentEntries: Record<string, unknown[]>;
  matches: Record<string, unknown[]>;
  notifications: unknown[];
  followsAndAlerts: Record<string, unknown[]>;
  privateNotes: unknown[];
  other: Record<string, unknown[]>;
  /** id → name of every other player mentioned above (names only). */
  playerNames: Record<string, string>;
  notIncluded: string[];
  couldNotRead: string[];
}

type Outcome = { kind: "rows"; rows: unknown[] } | { kind: "missing" } | { kind: "denied" } | { kind: "error"; message: string };

async function readAll(read: TableReader, source: Source): Promise<Outcome> {
  const rows: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const { data, error } = await read({
      table: source.table,
      columns: source.columns,
      filter: source.filter,
      order: source.order,
      range: [from, from + PAGE - 1],
    });
    if (error) {
      if (error.code && NOT_APPLIED.has(error.code)) return { kind: "missing" };
      if (error.code && NOT_READABLE.has(error.code)) return { kind: "denied" };
      return { kind: "error", message: error.message };
    }
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE || source.single) break;
  }
  return { kind: "rows", rows };
}

/** Runs `tasks` with at most `limit` at a time, keeping their order. */
async function pooled<T>(tasks: Array<() => Promise<T>>, limit: number): Promise<T[]> {
  const out: T[] = [];
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      out[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

const PREF_KEYS = [
  "pref_receive_push",
  "pref_receive_email",
  "pref_notify_buddy_status",
  "pref_notify_smash",
  "pref_notify_point",
  "pref_notify_serve",
  "pref_notify_whistle",
  "pref_notify_victory",
  "default_match_reminder_mins",
] as const;

/** The other players a section mentions, by id. */
const MENTION_COLUMNS = [
  "player_id",
  "partner_id",
  "from_player_id",
  "to_player_id",
  "player1_id",
  "player2_id",
  "player3_id",
  "player4_id",
  "blocked_id",
  "reported_player_id",
  "endorsed_player_id",
];

export function mentionedPlayerIds(sections: unknown[][], self: string[]): string[] {
  const ids = new Set<string>();
  for (const rows of sections) {
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      for (const col of MENTION_COLUMNS) {
        const v = (row as Record<string, unknown>)[col];
        if (typeof v === "string" && v && !self.includes(v)) ids.add(v);
      }
    }
  }
  return Array.from(ids).sort();
}

export async function buildMyDataExport(deps: MyDataDeps): Promise<MyDataExport> {
  const { authUserId, playerId, read } = deps;
  const now = deps.now ?? new Date();
  const sources = myDataSources(authUserId, playerId);

  const [outcomes, own] = await Promise.all([
    pooled(sources.map((s) => () => readAll(read, s)), 4),
    deps.fetchOwnPrivate().catch(() => null),
  ]);

  const result: MyDataExport = {
    about: {
      app: "IISc Badminton Club",
      generatedAt: generatedAtLabel(now),
      playerId,
      accountId: authUserId,
      explanation:
        "Everything the club app keeps that belongs to you: your profile, tournament entries, matches, notifications, follows and alert settings, private notes and the rest below. Other players appear only by id and name.",
    },
    profile: null,
    alertPreferences: {},
    tournamentEntries: {},
    matches: {},
    notifications: [],
    followsAndAlerts: {},
    privateNotes: [],
    other: {},
    playerNames: {},
    notIncluded: [...NOT_IN_FILE],
    couldNotRead: [],
  };

  sources.forEach((source, i) => {
    const outcome = outcomes[i];
    if (outcome.kind === "missing") return;
    if (outcome.kind === "denied") {
      result.notIncluded.push(`${source.label}: kept by the club and not readable from the app.`);
      return;
    }
    if (outcome.kind === "error") {
      result.couldNotRead.push(`${source.label}: ${outcome.message}`);
      return;
    }
    const rows = outcome.rows;
    switch (source.group) {
      case "profile":
        result.profile = (rows[0] as Record<string, unknown> | undefined) ?? null;
        break;
      case "notifications":
        result.notifications = rows;
        break;
      case "privateNotes":
        result.privateNotes = rows;
        break;
      default:
        result[source.group][source.key] = rows;
    }
  });

  if (result.profile) {
    for (const key of PREF_KEYS) {
      if (key in result.profile) result.alertPreferences[key] = result.profile[key];
    }
    if (own) {
      result.profile = {
        ...result.profile,
        email: own.email,
        iisc_email: own.iisc_email,
        contact_number: own.contact_number,
        sr_number: own.sr_number,
      };
    }
  }

  const sectionsWithPeople = [
    result.privateNotes,
    ...Object.values(result.tournamentEntries),
    ...Object.values(result.matches),
    ...Object.values(result.followsAndAlerts),
    ...Object.values(result.other),
  ];
  const mentioned = mentionedPlayerIds(sectionsWithPeople, [playerId, authUserId]);
  for (let i = 0; i < mentioned.length; i += 150) {
    const { data, error } = await read({
      table: "players",
      columns: "id, full_name",
      filter: { kind: "in", column: "id", values: mentioned.slice(i, i + 150) },
      range: [0, PAGE - 1],
    });
    if (error) break;
    for (const p of (data ?? []) as Array<{ id: string; full_name: string | null }>) {
      if (p.full_name) result.playerNames[p.id] = p.full_name;
    }
  }

  return result;
}

/** "iisc-badminton-my-data-2026-12-21.json", dated in IST. */
export function myDataFileName(now: Date = new Date()): string {
  return `iisc-badminton-my-data-${fileDateStamp(now)}.json`;
}

/** The file's text: indented JSON, newline-terminated. */
export function myDataJson(data: MyDataExport): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}
