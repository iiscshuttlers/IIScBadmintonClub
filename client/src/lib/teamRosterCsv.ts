/**
 * Team roster CSVs: one row per player, grouped into teams.
 *
 * Two screens read them: the Teams tab's "Bulk / CSV" import and the Host a
 * tournament wizard (TEAM tournaments). This file only parses and groups; the
 * writes (player matching, guest profiles, teams, rosters) live in
 * services/team/rosterImport.ts.
 *
 * Columns are found by their header names when the first row is a header, in
 * any order ("Team Name", "team_name" and "Team" all work). Without a header
 * the caller's column order is used, or else the Teams tab's original layout:
 *   Team Name, Short Name, Player Name, Email, Role   (5 columns, email has an @)
 *   Team Name, Short Name, Email, Role                (name taken from the email)
 */

export type RosterRole = "CAPTAIN" | "VICE_CAPTAIN" | "MANAGER" | "PLAYER";
export type RosterGender = "Male" | "Female";
export type RosterColumn = "team" | "short" | "name" | "email" | "role" | "gender";

export interface RosterCsvPlayer {
  /** As written, or built from the email's local part when the row has no name. */
  name: string;
  /** True when `name` was built from the email (so it is not used to match by name). */
  nameFromEmail: boolean;
  /** As written (trimmed); "" when the row has none. */
  email: string;
  role: RosterRole;
  gender: RosterGender | null;
  /** 1-based line in the pasted or uploaded text. */
  line: number;
}

export interface RosterCsvTeam {
  name: string;
  /** Upper case, at most 5 characters, unique within the file. */
  shortName: string;
  players: RosterCsvPlayer[];
}

export interface RosterCsvParse {
  teams: RosterCsvTeam[];
  playerCount: number;
  /** Rows that were skipped or changed, in plain English. */
  warnings: string[];
  hasHeader: boolean;
}

/** Column order of the wizard's roster template: team_name,player_name,email,gender. */
export const ROSTER_TEMPLATE_COLUMNS: readonly RosterColumn[] = ["team", "name", "email", "gender"];

type ColumnMap = Partial<Record<RosterColumn, number>>;

/** Header cells (lower case, letters and digits only) and the column each names. */
const HEADER_KEYS: Record<string, RosterColumn> = {
  team: "team",
  teamname: "team",
  teams: "team",
  shortname: "short",
  short: "short",
  teamshortname: "short",
  teamcode: "short",
  code: "short",
  abbreviation: "short",
  name: "name",
  playername: "name",
  player: "name",
  fullname: "name",
  email: "email",
  playeremail: "email",
  emailaddress: "email",
  emailid: "email",
  mail: "email",
  role: "role",
  playerrole: "role",
  gender: "gender",
  sex: "gender",
};

/** Cells that mean "nothing here" (the same set the wizard's entrant import ignores). */
const PLACEHOLDER = /^(na|n\/a|tbd|ytd|tba|-|none)$/i;

/** Words skipped when building a short name from a team name ("Team Alpha" -> "ALPHA"). */
const GENERIC_WORDS = new Set(["TEAM", "THE", "CLUB"]);

type RawRow = {
  team: string;
  short: string;
  name: string;
  nameFromEmail: boolean;
  email: string;
  role: string;
  gender: string;
};

/** One CSV line into trimmed cells. Handles "quoted, cells" and "" inside quotes. */
export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (ch === ",") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell.trim());
  return cells;
}

/** Lower case with single spaces, for comparing names. */
export function normalizeRosterName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The Teams tab's name for a player known only by email: "john.doe@x" -> "John Doe". */
function nameFromEmail(email: string): string {
  return email.split("@")[0].replace(/\./g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function clean(value: string | undefined): string {
  const v = (value ?? "").trim();
  return PLACEHOLDER.test(v) ? "" : v;
}

/** Column positions when `cells` is a header row (it names a team column and holds no email), else null. */
function readHeader(cells: string[]): ColumnMap | null {
  if (cells.some((c) => c.includes("@"))) return null;
  const map: ColumnMap = {};
  cells.forEach((cell, i) => {
    const col = HEADER_KEYS[cell.toLowerCase().replace(/[^a-z0-9]/g, "")];
    if (col && map[col] === undefined) map[col] = i;
  });
  return map.team === undefined ? null : map;
}

function columnsToMap(columns: readonly RosterColumn[]): ColumnMap {
  const map: ColumnMap = {};
  columns.forEach((col, i) => {
    if (map[col] === undefined) map[col] = i;
  });
  return map;
}

/** A row read by column positions (a header's, or the caller's order). */
function rowByColumns(map: ColumnMap, cells: string[], line: number, warnings: string[]): RawRow {
  const at = (col: RosterColumn) => {
    const i = map[col];
    return i === undefined ? "" : cells[i] ?? "";
  };
  let email = clean(at("email"));
  const typedName = clean(at("name"));
  if (email && !email.includes("@")) {
    warnings.push(`Line ${line}: "${email}" is not an email address, so ${typedName || "this player"} is matched by name only.`);
    email = "";
  }
  return {
    team: at("team").trim(),
    short: clean(at("short")),
    name: typedName || (email ? nameFromEmail(email) : ""),
    nameFromEmail: !typedName && !!email,
    email,
    role: clean(at("role")),
    gender: clean(at("gender")),
  };
}

/** A row in the Teams tab's original positional layout (see the file comment). */
function rowByLegacyLayout(cells: string[], line: number, warnings: string[]): RawRow | null {
  if (cells.length < 3) {
    warnings.push(`Line ${line}: needs at least Team Name, Short Name and Email, so it was skipped.`);
    return null;
  }
  if (cells.length >= 5 && cells[3].includes("@")) {
    const [team, short, nameCell, email, role] = cells;
    const name = clean(nameCell);
    return { team, short: clean(short), name: name || nameFromEmail(email), nameFromEmail: !name, email, role: clean(role), gender: "" };
  }
  const [team, short, emailCell, role] = cells;
  const address = clean(emailCell);
  const email = address.includes("@") ? address : "";
  // An address-less cell here is a typed name (the old import made it the guest's name too).
  return { team, short: clean(short), name: address ? nameFromEmail(address) : "", nameFromEmail: !!email, email, role: clean(role), gender: "" };
}

function toRole(raw: string, line: number, warnings: string[]): RosterRole {
  if (!raw) return "PLAYER";
  const role = raw.toUpperCase().replace(/[\s-]+/g, "_");
  if (role === "CAPTAIN" || role === "VICE_CAPTAIN" || role === "MANAGER" || role === "PLAYER") return role;
  warnings.push(`Line ${line}: role "${raw}" is not CAPTAIN, VICE_CAPTAIN, MANAGER or PLAYER, so they are added as a player.`);
  return "PLAYER";
}

function toGender(raw: string, line: number, warnings: string[]): RosterGender | null {
  if (!raw) return null;
  const g = raw.toLowerCase();
  if (["m", "male", "man", "men", "boy"].includes(g)) return "Male";
  if (["f", "female", "woman", "women", "w", "girl"].includes(g)) return "Female";
  warnings.push(`Line ${line}: gender "${raw}" is not M or F, so it was left blank.`);
  return null;
}

/** Short-name ideas for a team name, best first: "Team Alpha" -> ALPHA, "Team 1" -> TEAM1, "Physics Smashers" -> PHYSI, PS. */
function shortNameIdeas(teamName: string): string[] {
  const words = teamName.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const numbers = words.filter((w) => /^\d+$/.test(w)).join("");
  const letters = words.filter((w) => !/^\d+$/.test(w));
  const meaningful = letters.filter((w) => !GENERIC_WORDS.has(w));
  const ideas: string[] = [];
  if (numbers && numbers.length < 5) ideas.push(letters.join("").slice(0, 5 - numbers.length) + numbers);
  if (meaningful.length) ideas.push(meaningful[0].slice(0, 5));
  if (meaningful.length > 1) ideas.push(meaningful.map((w) => w[0]).join("").slice(0, 5));
  ideas.push(words.join("").slice(0, 5));
  const unique = Array.from(new Set(ideas.filter(Boolean)));
  return unique.length ? unique : ["TEAM"];
}

/** A short name not in `taken` (upper case): `wanted` if given, else one built from the team name; numbered when needed. */
export function uniqueShortName(teamName: string, taken: ReadonlySet<string>, wanted = ""): string {
  const ideas = wanted.trim() ? [wanted.trim().toUpperCase().slice(0, 5)] : shortNameIdeas(teamName);
  const free = ideas.find((s) => !taken.has(s));
  if (free) return free;
  for (let n = 2; ; n++) {
    const suffix = String(n);
    const candidate = ideas[0].slice(0, Math.max(0, 5 - suffix.length)) + suffix;
    if (!taken.has(candidate)) return candidate;
  }
}

type TeamGroup = { team: RosterCsvTeam; wantedShort: string; captainLines: number[] };

/**
 * Parses a roster CSV and groups its players into teams, in the order teams
 * first appear (team names match ignoring case and extra spaces). Blank lines
 * are ignored; rows without a team, or without a player name and email, are
 * skipped with a warning; a player listed twice (same email, or same name when
 * neither row has an email) is kept once, on the first team listed.
 *
 * `columns` is the column order assumed when the file has no header row; leave
 * it out for the Teams tab's original layout.
 */
export function parseTeamRosterCsv(text: string, options: { columns?: readonly RosterColumn[] } = {}): RosterCsvParse {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const warnings: string[] = [];
  const groups = new Map<string, TeamGroup>();
  const seenPlayers = new Map<string, { teamKey: string; teamName: string; line: number }>();
  let hasHeader = false;
  let started = false;
  let columns: ColumnMap | null = options.columns ? columnsToMap(options.columns) : null;

  for (let index = 0; index < lines.length; index++) {
    const line = index + 1;
    const cells = splitCsvLine(lines[index]);
    if (cells.every((c) => c === "")) continue;

    if (!started) {
      started = true;
      const header = readHeader(cells);
      if (header) {
        hasHeader = true;
        // A header without a player name or email column is skipped and rows are read by position.
        if (header.name !== undefined || header.email !== undefined) columns = header;
        continue;
      }
    }

    const row = columns ? rowByColumns(columns, cells, line, warnings) : rowByLegacyLayout(cells, line, warnings);
    if (!row) continue;
    if (!row.team) {
      warnings.push(`Line ${line}: no team name, so it was skipped.`);
      continue;
    }
    if (!row.name && !row.email) {
      warnings.push(`Line ${line}: no player name or email, so it was skipped.`);
      continue;
    }

    const teamKey = normalizeRosterName(row.team);
    let group = groups.get(teamKey);
    if (!group) {
      group = { team: { name: row.team, shortName: "", players: [] }, wantedShort: "", captainLines: [] };
      groups.set(teamKey, group);
    }
    if (!group.wantedShort && row.short) group.wantedShort = row.short;

    const playerKey = row.email ? `email:${row.email.toLowerCase()}` : `name:${normalizeRosterName(row.name)}`;
    const earlier = seenPlayers.get(playerKey);
    if (earlier) {
      warnings.push(
        earlier.teamKey === teamKey
          ? `Line ${line}: ${row.name} is already listed for ${earlier.teamName} (line ${earlier.line}), so it was skipped.`
          : `Line ${line}: ${row.name} is already on ${earlier.teamName} (line ${earlier.line}); a player can be on one team only, so it was skipped.`,
      );
      continue;
    }
    seenPlayers.set(playerKey, { teamKey, teamName: group.team.name, line });

    const role = toRole(row.role, line, warnings);
    if (role === "CAPTAIN") group.captainLines.push(line);
    group.team.players.push({
      name: row.name,
      nameFromEmail: row.nameFromEmail,
      email: row.email,
      role,
      gender: toGender(row.gender, line, warnings),
      line,
    });
  }

  // Short names are unique per tournament: the ones the file gives are claimed first.
  const all = Array.from(groups.values());
  const taken = new Map<string, string>();
  for (const { team, wantedShort } of [...all.filter((g) => g.wantedShort), ...all.filter((g) => !g.wantedShort)]) {
    const wanted = wantedShort.toUpperCase().slice(0, 5);
    team.shortName = uniqueShortName(team.name, new Set(taken.keys()), wanted);
    if (wanted && team.shortName !== wanted) {
      warnings.push(`${team.name}: short name "${wanted}" is already used by ${taken.get(wanted)}, so it becomes "${team.shortName}".`);
    }
    taken.set(team.shortName, team.name);
  }
  for (const { team, captainLines } of all) {
    if (captainLines.length > 1) {
      warnings.push(`${team.name} has ${captainLines.length} captains (lines ${captainLines.join(", ")}); the last one listed becomes captain.`);
    }
  }

  const teams = all.map((g) => g.team);
  return { teams, playerCount: teams.reduce((n, t) => n + t.players.length, 0), warnings, hasHeader };
}

/** Teams over the roster limit or under the minimum (limits of 0 or less are ignored). */
export function rosterSizeWarnings(teams: readonly RosterCsvTeam[], min: number, max: number): string[] {
  const out: string[] = [];
  for (const team of teams) {
    const n = team.players.length;
    if (max > 0 && n > max) out.push(`${team.name} has ${n} players; the roster limit is ${max}.`);
    else if (min > 0 && n < min) out.push(`${team.name} has ${n} player${n === 1 ? "" : "s"}; the minimum is ${min}.`);
  }
  return out;
}

export function rosterGenderCounts(players: readonly RosterCsvPlayer[]): { male: number; female: number; unknown: number } {
  let male = 0;
  let female = 0;
  for (const p of players) {
    if (p.gender === "Male") male++;
    else if (p.gender === "Female") female++;
  }
  return { male, female, unknown: players.length - male - female };
}

/** A player the import may match by exact name. */
export interface RosterDirectoryPlayer {
  id: string;
  full_name: string | null;
  is_guest?: boolean | null;
}

/**
 * The registered (non-guest) player whose full name equals `name`, ignoring
 * case and extra spaces. Two or more such players is ambiguous: no match.
 */
export function matchPlayerByName(
  directory: readonly RosterDirectoryPlayer[],
  name: string,
): { id: string | null; ambiguous: boolean } {
  const key = normalizeRosterName(name);
  if (!key) return { id: null, ambiguous: false };
  const ids = new Set(directory.filter((p) => !p.is_guest && normalizeRosterName(p.full_name ?? "") === key).map((p) => p.id));
  if (ids.size === 1) return { id: [...ids][0], ambiguous: false };
  return { id: null, ambiguous: ids.size > 1 };
}

/** A roster member's name without the " (Guest)" the import adds to guest profiles, for comparing. */
export function rosterNameKey(fullName: string): string {
  return normalizeRosterName(fullName.replace(/\s*\(guest\)\s*$/i, ""));
}
