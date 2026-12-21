import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "@/lib/supabase";
import { teamService } from "@/services/teamService";
import { ROSTER_TEMPLATE_COLUMNS, parseTeamRosterCsv } from "@/lib/teamRosterCsv";
import { importTeamRosters, rosterImportSummary } from "./rosterImport";

vi.mock("@/lib/supabase", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/services/teamService", () => ({
  teamService: {
    findPlayersByEmail: vi.fn(),
    createGuestPlayerWithEmail: vi.fn(),
    findExistingTeamByName: vi.fn(),
    createTeam: vi.fn(),
    updateTeamCaptain: vi.fn(),
    addTeamMember: vi.fn(),
    upsertTeamMember: vi.fn(),
    deleteTeamMembersByTeamId: vi.fn(),
    getTournamentTeamMembers: vi.fn(),
  },
}));

const svc = vi.mocked(teamService);
const from = vi.mocked(supabase.from);

/** players.select(...).is(...) resolving to `rows`. */
function directory(rows: Array<{ id: string; full_name: string; is_guest: boolean | null }>) {
  const query = { select: vi.fn(() => query), is: vi.fn(() => Promise.resolve({ data: rows, error: null })) };
  from.mockReturnValue(query as never);
  return query;
}

const pgError = (code: string, message: string) => Object.assign(new Error(message), { code });

const members: Record<string, string> = { "member@x.com": "m-1" };

beforeEach(() => {
  vi.clearAllMocks();
  svc.findPlayersByEmail.mockImplementation(async (email: string) => (members[email] ? [{ id: members[email], is_guest: false }] : []));
  let guests = 0;
  svc.createGuestPlayerWithEmail.mockImplementation(async () => ({ id: `guest-${++guests}` }));
  svc.findExistingTeamByName.mockResolvedValue(null);
  let teams = 0;
  svc.createTeam.mockImplementation(async (_t: string, name: string) => ({ id: `team-${++teams}`, name }) as Awaited<ReturnType<typeof teamService.createTeam>>);
  svc.addTeamMember.mockResolvedValue({} as Awaited<ReturnType<typeof teamService.addTeamMember>>);
  svc.upsertTeamMember.mockResolvedValue(undefined);
  svc.updateTeamCaptain.mockResolvedValue(undefined);
  svc.deleteTeamMembersByTeamId.mockResolvedValue(undefined);
  svc.getTournamentTeamMembers.mockResolvedValue([]);
});

const wizardCsv = [
  "team_name,player_name,email,gender",
  "Team Alpha,Member One,MEMBER@x.com,M",
  "Team Alpha,Known Name,,F",
  "Team Alpha,New Person,new@x.com,M",
  "Team Beta,Walk In,,F",
  "Team Beta,Known Name Two,kn2@elsewhere.com,M",
].join("\n");

describe("importTeamRosters (wizard: new tournament, match by name on)", () => {
  it("matches by email, then by exact name, and makes guests for the rest", async () => {
    directory([
      { id: "k-1", full_name: "Known Name", is_guest: false },
      { id: "k-2", full_name: "Known Name Two", is_guest: false },
      { id: "g-1", full_name: "Walk In", is_guest: true },
    ]);
    const { teams } = parseTeamRosterCsv(wizardCsv, { columns: ROSTER_TEMPLATE_COLUMNS });
    const progress: number[] = [];
    const result = await importTeamRosters({ tournamentId: "t1", teams, matchByName: true, onProgress: (d) => progress.push(d) });

    expect(svc.findPlayersByEmail).toHaveBeenCalledWith("member@x.com");
    // New person with an email: guest with that email. Walk-in with none: guest with a NULL email.
    expect(svc.createGuestPlayerWithEmail.mock.calls).toEqual([
      ["new@x.com", "New Person (Guest)"],
      [null, "Walk In (Guest)"],
    ]);
    // Each new team's first player is its captain; short names come from the parse.
    expect(svc.createTeam.mock.calls).toEqual([
      ["t1", "Team Alpha", "ALPHA", "m-1"],
      ["t1", "Team Beta", "BETA", "guest-2"],
    ]);
    expect(svc.addTeamMember.mock.calls.map(([a]) => [a.teamId, a.playerId, a.role])).toEqual([
      ["team-1", "m-1", "PLAYER"],
      ["team-1", "k-1", "PLAYER"],
      ["team-1", "guest-1", "PLAYER"],
      ["team-2", "guest-2", "PLAYER"],
      ["team-2", "k-2", "PLAYER"],
    ]);
    expect(from).toHaveBeenCalledTimes(1); // the name list is loaded once
    expect(progress).toEqual([1, 2, 3, 4, 5]);
    expect(result).toMatchObject({
      teamsCreated: 2,
      teamsWithPlayers: 2,
      teamsFailed: [],
      playersTotal: 5,
      playersAdded: 5,
      playersFailed: 0,
      matchedByEmail: 1,
      matchedByName: 2,
      guestsCreated: 2,
      errors: [],
    });
    expect(rosterImportSummary(result, 2)).toEqual({
      ok: true,
      title: "Imported 2 teams and 5 players",
      description:
        "3 players matched to existing profiles (1 by email, 2 by name); 2 unmatched added as guest profiles (link them later with Resolve Guests).",
    });
  });

  it("does not guess between members who share a name", async () => {
    directory([
      { id: "a", full_name: "Rahul Kumar", is_guest: false },
      { id: "b", full_name: "Rahul Kumar", is_guest: false },
    ]);
    const { teams } = parseTeamRosterCsv("team_name,player_name\nT,Rahul Kumar", { columns: ROSTER_TEMPLATE_COLUMNS });
    const result = await importTeamRosters({ tournamentId: "t1", teams, matchByName: true });
    expect(svc.createGuestPlayerWithEmail).toHaveBeenCalledWith(null, "Rahul Kumar (Guest)");
    expect(result.guestsCreated).toBe(1);
    expect(result.errors).toEqual([
      "More than one member is named Rahul Kumar, so line 2 was added as a guest; link it with Resolve Guests.",
    ]);
  });

  it("makes a CAPTAIN row the captain of a new team", async () => {
    const { teams } = parseTeamRosterCsv("team,player,email,role\nT,A,a@x.com,\nT,B,b@x.com,CAPTAIN");
    await importTeamRosters({ tournamentId: "t1", teams });
    expect(svc.createTeam).toHaveBeenCalledWith("t1", "T", "T", "guest-1");
    expect(svc.updateTeamCaptain).toHaveBeenCalledWith("team-1", "guest-2");
    expect(svc.addTeamMember.mock.calls.map(([a]) => a.role)).toEqual(["PLAYER", "CAPTAIN"]);
  });

  it("keeps going when one team fails, and says what is left for the Teams tab", async () => {
    svc.createTeam.mockImplementation(async (_t: string, name: string) => {
      if (name === "Team Alpha") throw pgError("23505", 'duplicate key value violates unique constraint "idx_tournament_teams_short_name"');
      return { id: "team-b", name } as Awaited<ReturnType<typeof teamService.createTeam>>;
    });
    directory([]);
    const { teams } = parseTeamRosterCsv(wizardCsv, { columns: ROSTER_TEMPLATE_COLUMNS });
    const result = await importTeamRosters({ tournamentId: "t1", teams, matchByName: true });

    // After the team failed, no more guests were made for its players.
    expect(svc.createGuestPlayerWithEmail).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      teamsCreated: 1,
      teamsFailed: ["Team Alpha"],
      teamsWithPlayers: 1,
      playersAdded: 2,
      playersFailed: 3,
      errors: ["Short Name 'ALPHA' is already taken."],
    });
    const summary = rosterImportSummary(result, 2);
    expect(summary.ok).toBe(false);
    expect(summary.title).toBe("Tournament created. Imported 1 of 2 teams and 2 of 5 players");
    expect(summary.description).toContain("Short Name 'ALPHA' is already taken.");
    expect(summary.description).toMatch(/Finish the rest in the Teams tab\.$/);
  });

  it("reports a full failure without throwing", async () => {
    svc.createTeam.mockRejectedValue(new Error("network down"));
    const { teams } = parseTeamRosterCsv("team_name,player_name,email\nT,A,member@x.com", { columns: ROSTER_TEMPLATE_COLUMNS });
    const result = await importTeamRosters({ tournamentId: "t1", teams });
    expect(result).toMatchObject({ playersAdded: 0, playersFailed: 1, errors: ["Error creating team 'T'."] });
    expect(rosterImportSummary(result, 1)).toEqual({
      ok: false,
      title: "Tournament created, but no teams were imported",
      description: "Error creating team 'T'. Finish the rest in the Teams tab.",
    });
  });
});

describe("importTeamRosters (Teams tab: email matching only)", () => {
  it("never loads the name list, so a name-only player becomes a guest", async () => {
    const { teams } = parseTeamRosterCsv("Team,Short,Player,Email\nPhysics,PHY,Known Name,");
    await importTeamRosters({ tournamentId: "t1", teams });
    expect(from).not.toHaveBeenCalled();
    expect(svc.createGuestPlayerWithEmail).toHaveBeenCalledWith(null, "Known Name (Guest)");
  });

  it("merge: counts someone already on the team as imported, and someone on another team as an error", async () => {
    svc.findExistingTeamByName.mockResolvedValue({ id: "existing" });
    svc.addTeamMember
      .mockRejectedValueOnce(pgError("23505", 'duplicate key value violates unique constraint "tournament_team_members_team_id_player_id_key"'))
      .mockRejectedValueOnce(pgError("23505", 'duplicate key value violates unique constraint "idx_ttm_unique_active_player_per_tournament"'));
    const { teams } = parseTeamRosterCsv("Physics,PHY,member@x.com,PLAYER\nPhysics,PHY,other@x.com,PLAYER");
    const result = await importTeamRosters({ tournamentId: "t1", teams, mode: "merge" });
    expect(svc.createTeam).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      teamsExisting: 1,
      playersAdded: 0,
      playersAlreadyOnTeam: 1,
      playersFailed: 1,
      errors: ["other@x.com is already on another team in this tournament."],
    });
  });

  it("merge: does not make a second guest for someone already on the team by name", async () => {
    svc.findExistingTeamByName.mockResolvedValue({ id: "existing" });
    svc.getTournamentTeamMembers.mockResolvedValue([
      { id: "row", tournament_id: "t1", team_id: "existing", player_id: "guest-old", role: "PLAYER", status: "ACTIVE", player: { id: "guest-old", full_name: "Walk In (Guest)", email: null, is_guest: true } },
    ]);
    const { teams } = parseTeamRosterCsv("team_name,player_name\nPhysics,walk in", { columns: ROSTER_TEMPLATE_COLUMNS });
    const result = await importTeamRosters({ tournamentId: "t1", teams });
    expect(svc.createGuestPlayerWithEmail).not.toHaveBeenCalled();
    expect(svc.addTeamMember).not.toHaveBeenCalled();
    expect(result).toMatchObject({ playersAlreadyOnTeam: 1, playersFailed: 0 });
  });

  it("replace: clears an existing team's roster once, then upserts with roles", async () => {
    svc.findExistingTeamByName.mockResolvedValue({ id: "existing" });
    const { teams } = parseTeamRosterCsv("Physics,PHY,member@x.com,CAPTAIN\nPhysics,PHY,b@x.com,VICE_CAPTAIN");
    const result = await importTeamRosters({ tournamentId: "t1", teams, mode: "replace" });
    expect(svc.deleteTeamMembersByTeamId).toHaveBeenCalledTimes(1);
    expect(svc.deleteTeamMembersByTeamId).toHaveBeenCalledWith("existing");
    expect(svc.getTournamentTeamMembers).not.toHaveBeenCalled();
    expect(svc.updateTeamCaptain).toHaveBeenCalledWith("existing", "m-1");
    expect(svc.upsertTeamMember.mock.calls.map(([a]) => [a.playerId, a.role])).toEqual([
      ["m-1", "CAPTAIN"],
      ["guest-1", "VICE_CAPTAIN"],
    ]);
    expect(result).toMatchObject({ playersAdded: 2, playersFailed: 0 });
  });

  it("does not put the same person on two teams when two rows resolve to one profile", async () => {
    members["alias@x.com"] = "m-1";
    try {
      const { teams } = parseTeamRosterCsv("A,A,member@x.com,PLAYER\nB,B,alias@x.com,PLAYER\nB,B,c@x.com,PLAYER");
      const result = await importTeamRosters({ tournamentId: "t1", teams });
      expect(svc.addTeamMember.mock.calls.map(([a]) => a.playerId)).toEqual(["m-1", "guest-1"]);
      expect(result.playersFailed).toBe(1);
      expect(result.errors[0]).toMatch(/is the same player as an earlier row on A/);
    } finally {
      delete members["alias@x.com"];
    }
  });
});
