import { supabase } from "@/lib/supabase";
import { teamService } from "@/services/teamService";
import {
  matchPlayerByName,
  rosterNameKey,
  type RosterCsvPlayer,
  type RosterCsvTeam,
  type RosterDirectoryPlayer,
} from "@/lib/teamRosterCsv";

/**
 * Writes parsed roster CSVs (lib/teamRosterCsv.ts) into a tournament: finds or
 * creates each team, matches every player to a profile and adds them to the
 * roster. Used by the Teams tab's "Bulk / CSV" import and by the Host a
 * tournament wizard right after it creates a TEAM tournament.
 *
 * Players are matched by account or IISc email (server lookup, registered
 * account first); with `matchByName`, a player whose email finds nobody (or who
 * has none) is matched by exact name to a registered member, when exactly one
 * member has that name. Anyone else gets a new guest profile named
 * "<name> (Guest)", with their email when the row has one, as the Teams tab
 * always did.
 *
 * A failure on one team or player never stops the rest; the result says what
 * was and wasn't imported.
 */

/** merge: add players, skip ones already on the team. update: also set roles. replace: clear each existing team's roster first. */
export type RosterImportMode = "merge" | "update" | "replace";

export interface RosterImportOptions {
  tournamentId: string;
  teams: readonly RosterCsvTeam[];
  mode?: RosterImportMode;
  /** Also match by exact name among registered members (see above). */
  matchByName?: boolean;
  /** Called after each player, with the number done and the total. */
  onProgress?: (done: number, total: number) => void;
}

export interface RosterImportResult {
  /** Teams created by this import. */
  teamsCreated: number;
  /** Teams that already existed and were added to. */
  teamsExisting: number;
  /** Teams that could not be created or cleared (none of their players were added). */
  teamsFailed: string[];
  /** Teams with at least one player from the file on their roster. */
  teamsWithPlayers: number;
  playersTotal: number;
  playersAdded: number;
  /** Merge mode: already on that team's roster, so not added again. */
  playersAlreadyOnTeam: number;
  playersFailed: number;
  /** Of the players on a roster: found by email. */
  matchedByEmail: number;
  /** Of the players on a roster: found by exact name (a member, or someone already on the team). */
  matchedByName: number;
  /** Of the players on a roster: unmatched, so given a new guest profile. */
  guestsCreated: number;
  /** What went wrong or needs a look, one message per problem. */
  errors: string[];
}

type Resolved = { id: string; via: "email" | "name" | "guest" };

function errorInfo(e: unknown): { code: string; message: string } {
  if (e && typeof e === "object") {
    const { code, message } = e as { code?: unknown; message?: unknown };
    return { code: typeof code === "string" ? code : "", message: typeof message === "string" ? message : "" };
  }
  return { code: "", message: String(e ?? "") };
}

/** Every player's id, name and guest flag, for exact-name matching (no contact columns). */
async function loadNameDirectory(): Promise<RosterDirectoryPlayer[]> {
  const { data, error } = await supabase.from("players").select("id, full_name, is_guest").is("deleted_at", null);
  if (error) throw error;
  return data ?? [];
}

export async function importTeamRosters(options: RosterImportOptions): Promise<RosterImportResult> {
  const { tournamentId, teams, mode = "merge", matchByName = false, onProgress } = options;
  const result: RosterImportResult = {
    teamsCreated: 0,
    teamsExisting: 0,
    teamsFailed: [],
    teamsWithPlayers: 0,
    playersTotal: teams.reduce((n, t) => n + t.players.length, 0),
    playersAdded: 0,
    playersAlreadyOnTeam: 0,
    playersFailed: 0,
    matchedByEmail: 0,
    matchedByName: 0,
    guestsCreated: 0,
    errors: [],
  };
  const errors = new Set<string>();
  /** Player id -> team name, for everyone this import put on (or found on) a roster. */
  const placed = new Map<string, string>();
  let done = 0;

  const land = (who: Resolved, teamName: string, alreadyOnTeam: boolean) => {
    if (alreadyOnTeam) result.playersAlreadyOnTeam++;
    else result.playersAdded++;
    if (who.via === "email") result.matchedByEmail++;
    else if (who.via === "name") result.matchedByName++;
    else result.guestsCreated++;
    placed.set(who.id, teamName);
  };

  let directory: RosterDirectoryPlayer[] | null = null;
  const nameDirectory = async (): Promise<RosterDirectoryPlayer[]> => {
    if (!directory) {
      try {
        directory = await loadNameDirectory();
      } catch {
        directory = [];
        errors.add("Could not load the player list, so players were matched by email only.");
      }
    }
    return directory;
  };

  // Rosters of teams that existed before the import (team id -> name key -> player id),
  // so importing the same file again does not add a second guest for the same person.
  let rosters: Map<string, Map<string, string>> | null = null;
  const existingMember = async (teamId: string, name: string): Promise<string | null> => {
    if (!rosters) {
      const byTeam = new Map<string, Map<string, string>>();
      try {
        for (const m of await teamService.getTournamentTeamMembers(tournamentId)) {
          if (!m.player?.full_name) continue;
          const names = byTeam.get(m.team_id) ?? new Map<string, string>();
          names.set(rosterNameKey(m.player.full_name), m.player_id);
          byTeam.set(m.team_id, names);
        }
      } catch {
        // Without the rosters, players are matched as usual and a duplicate is reported by the database.
      }
      rosters = byTeam;
    }
    return rosters.get(teamId)?.get(rosterNameKey(name)) ?? null;
  };

  const resolvePlayer = async (p: RosterCsvPlayer): Promise<Resolved> => {
    if (p.email) {
      const found = await teamService.findPlayersByEmail(p.email.trim().toLowerCase());
      const hit = found.find((m) => !m.is_guest) ?? found[0];
      if (hit) return { id: hit.id, via: "email" };
    }
    if (matchByName && !p.nameFromEmail) {
      const { id, ambiguous } = matchPlayerByName(await nameDirectory(), p.name);
      if (id) return { id, via: "name" };
      if (ambiguous) {
        errors.add(`More than one member is named ${p.name}, so line ${p.line} was added as a guest; link it with Resolve Guests.`);
      }
    }
    // The RPC stores a NULL address when given one (its generated type says string): name-only guests get no email.
    const guest = await teamService.createGuestPlayerWithEmail(p.email || (null as unknown as string), `${p.name} (Guest)`);
    return { id: guest.id, via: "guest" };
  };

  for (const team of teams) {
    let teamId: string | null = null;
    let lookedUp = false;
    let teamExisted = false;
    let teamFailed = false;

    const failTeam = (message: string) => {
      errors.add(message);
      teamFailed = true;
      result.teamsFailed.push(team.name);
      result.playersFailed++;
    };

    for (const p of team.players) {
      const label = p.email || p.name;
      try {
        if (teamFailed) {
          result.playersFailed++;
          continue;
        }

        if (!lookedUp) {
          lookedUp = true;
          const existing = await teamService.findExistingTeamByName(tournamentId, team.name);
          if (existing) {
            teamId = existing.id;
            teamExisted = true;
            result.teamsExisting++;
            if (mode === "replace") {
              try {
                await teamService.deleteTeamMembersByTeamId(teamId);
              } catch {
                failTeam(`Could not clear the roster of ${team.name}, so it was left as it was.`);
                continue;
              }
            }
          }
        }

        // Someone already on this (existing) team under the same name is not matched again.
        const onRoster = teamId && teamExisted && mode !== "replace" ? await existingMember(teamId, p.name) : null;
        if (onRoster && mode === "merge") {
          land({ id: onRoster, via: "name" }, team.name, true);
          continue;
        }

        let who: Resolved;
        try {
          who = onRoster ? { id: onRoster, via: "name" } : await resolvePlayer(p);
        } catch {
          errors.add(`Failed to create guest profile for ${label}.`);
          result.playersFailed++;
          continue;
        }

        const elsewhere = placed.get(who.id);
        if (elsewhere) {
          errors.add(`${p.name} (line ${p.line}) is the same player as an earlier row on ${elsewhere}, so they were not added again.`);
          result.playersFailed++;
          continue;
        }

        let justCreated = false;
        if (!teamId) {
          try {
            // A new team needs a captain: the first player, until a CAPTAIN row says otherwise.
            teamId = (await teamService.createTeam(tournamentId, team.name, team.shortName, who.id)).id;
            justCreated = true;
            result.teamsCreated++;
          } catch (createError) {
            const { code, message } = errorInfo(createError);
            if (code === "23505" && message.includes("short_name")) failTeam(`Short Name '${team.shortName}' is already taken.`);
            else if (code === "23505" && message.includes("captain")) failTeam(`${label} already captains another team, so ${team.name} was not created.`);
            else if (code === "23505" && message.includes("name")) failTeam(`Team Name '${team.name}' is already taken.`);
            else failTeam(`Error creating team '${team.name}'.`);
            continue;
          }
        }

        if (p.role === "CAPTAIN" && !justCreated) {
          try {
            await teamService.updateTeamCaptain(teamId, who.id);
          } catch {
            errors.add(`Could not make ${label} captain of ${team.name}.`);
          }
        }

        if (mode === "merge") {
          try {
            await teamService.addTeamMember({ teamId, tournamentId, playerId: who.id, role: p.role });
          } catch (memberError) {
            const { code, message } = errorInfo(memberError);
            if (code === "23505" && message.includes("per_tournament")) {
              errors.add(`${label} is already on another team in this tournament.`);
              result.playersFailed++;
            } else if (code === "23505") {
              land(who, team.name, true); // already on this team's roster
            } else {
              errors.add(`Failed to add ${label} to ${team.name}.`);
              result.playersFailed++;
            }
            continue;
          }
        } else {
          try {
            await teamService.upsertTeamMember({ teamId, tournamentId, playerId: who.id, role: p.role });
          } catch {
            errors.add(`Failed to update ${label}.`);
            result.playersFailed++;
            continue;
          }
        }
        land(who, team.name, false);
      } finally {
        done++;
        onProgress?.(done, result.playersTotal);
      }
    }
  }

  result.teamsWithPlayers = new Set(placed.values()).size;
  result.errors = Array.from(errors);
  return result;
}

/**
 * The wizard's toast after importing a roster into a new tournament: a success
 * when every player went in, otherwise a warning saying what was imported and
 * that the rest can be finished in the Teams tab.
 */
export function rosterImportSummary(
  result: RosterImportResult,
  teamCount: number,
): { ok: boolean; title: string; description: string } {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const playersIn = result.playersAdded + result.playersAlreadyOnTeam;
  const matched = result.matchedByEmail + result.matchedByName;
  const how = result.matchedByName > 0 ? ` (${result.matchedByEmail} by email, ${result.matchedByName} by name)` : "";
  const matching =
    `${plural(matched, "player")} matched to existing profiles${how}; ` +
    (result.guestsCreated > 0
      ? `${result.guestsCreated} unmatched added as guest profiles (link them later with Resolve Guests).`
      : "none unmatched.");
  const problems =
    result.errors.slice(0, 3).join(" ") + (result.errors.length > 3 ? ` …and ${result.errors.length - 3} more.` : "");

  const ok = result.playersFailed === 0 && playersIn === result.playersTotal;
  if (ok) {
    return {
      ok,
      title: `Imported ${plural(result.teamsWithPlayers, "team")} and ${plural(playersIn, "player")}`,
      description: [matching, problems].filter(Boolean).join(" "),
    };
  }
  const title =
    playersIn === 0
      ? "Tournament created, but no teams were imported"
      : `Tournament created. Imported ${result.teamsWithPlayers} of ${plural(teamCount, "team")} and ${playersIn} of ${plural(result.playersTotal, "player")}`;
  const description = [playersIn > 0 ? matching : "", problems, "Finish the rest in the Teams tab."].filter(Boolean).join(" ");
  return { ok, title, description };
}
