import { describe, expect, it } from "vitest";
import {
  ROSTER_TEMPLATE_COLUMNS,
  matchPlayerByName,
  parseTeamRosterCsv,
  rosterGenderCounts,
  rosterNameKey,
  rosterSizeWarnings,
  splitCsvLine,
  uniqueShortName,
} from "@/lib/teamRosterCsv";

const wizard = (text: string) => parseTeamRosterCsv(text, { columns: ROSTER_TEMPLATE_COLUMNS });
const roster = (text: string) =>
  wizard(text).teams.map((t) => ({ team: t.name, short: t.shortName, players: t.players.map((p) => p.name) }));

describe("parseTeamRosterCsv: team grouping", () => {
  it("groups the wizard template's rows into teams, in the order teams first appear", () => {
    const parsed = wizard(
      [
        "team_name,player_name,email,gender",
        "Team Alpha,John Doe,john@gmail.com,M",
        "Team Beta,Sam Lee,sam@gmail.com,M",
        "Team Alpha,Jane Smith,jane@iisc.ac.in,F",
      ].join("\n"),
    );
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.playerCount).toBe(3);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.teams.map((t) => t.name)).toEqual(["Team Alpha", "Team Beta"]);
    expect(parsed.teams[0].players).toEqual([
      { name: "John Doe", nameFromEmail: false, email: "john@gmail.com", role: "PLAYER", gender: "Male", line: 2 },
      { name: "Jane Smith", nameFromEmail: false, email: "jane@iisc.ac.in", role: "PLAYER", gender: "Female", line: 4 },
    ]);
  });

  it("matches team names ignoring case and extra spaces, keeping the first spelling", () => {
    expect(roster("team_name,player_name,email,gender\nPhysics  Smashers,A,,\nphysics smashers,B,,\n")).toEqual([
      { team: "Physics  Smashers", short: "PHYSI", players: ["A", "B"] },
    ]);
  });

  it("gives teams without a short name distinct ones (short names are unique per tournament)", () => {
    const shorts = wizard("team_name,player_name\nTeam Alpha,A\nTeam Beta,B\nTeam 1,C\nTeam 2,D\nAlpha,E").teams.map((t) => t.shortName);
    expect(shorts).toEqual(["ALPHA", "BETA", "TEAM1", "TEAM2", "ALPH2"]);
    expect(new Set(shorts).size).toBe(shorts.length);
  });

  it("keeps a short name from the file, numbering a clash and saying so", () => {
    const parsed = parseTeamRosterCsv(
      "Team Name,Short Name,Player Name,Email\nPhysics,PHY,A,a@x.com\nPhysics Two,phy,B,b@x.com\nPhy,,C,c@x.com",
    );
    expect(parsed.teams.map((t) => t.shortName)).toEqual(["PHY", "PHY2", "PHY3"]);
    expect(parsed.warnings).toEqual(['Physics Two: short name "PHY" is already used by Physics, so it becomes "PHY2".']);
  });

  it("reads quoted cells with commas", () => {
    expect(splitCsvLine('"Smashers, The",  "Doe, John" ,"say ""hi""",')).toEqual(["Smashers, The", "Doe, John", 'say "hi"', ""]);
    expect(roster('team_name,player_name,email\n"Smashers, The","Doe, John",j@x.com')).toEqual([
      { team: "Smashers, The", short: "SMASH", players: ["Doe, John"] },
    ]);
  });
});

describe("parseTeamRosterCsv: blank and incomplete rows", () => {
  it("ignores blank lines, comma-only lines, CRLF line ends and a byte-order mark", () => {
    const parsed = wizard("\uFEFFteam_name,player_name,email,gender\r\n\r\nTeam A,P1,p1@x.com,M\r\n , , ,\r\n   \r\nTeam A,P2,,F\r\n");
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.teams).toHaveLength(1);
    expect(parsed.teams[0].players.map((p) => [p.name, p.line])).toEqual([["P1", 3], ["P2", 6]]);
    expect(parsed.warnings).toEqual([]);
  });

  it("skips rows with no team, or with neither a name nor an email, and says which line", () => {
    const parsed = wizard("team_name,player_name,email,gender\n,Orphan,o@x.com,M\nTeam A,,,F\nTeam A,TBD,-,\nTeam A,Real,,M");
    expect(parsed.teams[0].players.map((p) => p.name)).toEqual(["Real"]);
    expect(parsed.warnings).toEqual([
      "Line 2: no team name, so it was skipped.",
      "Line 3: no player name or email, so it was skipped.",
      "Line 4: no player name or email, so it was skipped.",
    ]);
  });

  it("names a player from their email when the name is blank, and drops an address without an @", () => {
    const parsed = wizard("team_name,player_name,email\nTeam A,,john.doe@iisc.ac.in\nTeam A,Sam,not-an-email");
    expect(parsed.teams[0].players.map((p) => [p.name, p.email, p.nameFromEmail])).toEqual([
      ["John Doe", "john.doe@iisc.ac.in", true],
      ["Sam", "", false],
    ]);
    expect(parsed.warnings).toEqual(['Line 3: "not-an-email" is not an email address, so Sam is matched by name only.']);
  });

  it("returns no teams for empty text", () => {
    expect(wizard("")).toEqual({ teams: [], playerCount: 0, warnings: [], hasHeader: false });
    expect(wizard("team_name,player_name,email,gender\n")).toMatchObject({ teams: [], playerCount: 0, hasHeader: true });
  });
});

describe("parseTeamRosterCsv: duplicate players", () => {
  it("keeps a player listed twice for the same team once (same email, any case)", () => {
    const parsed = wizard("team_name,player_name,email\nTeam A,John,john@x.com\nTeam A,Johnny,JOHN@x.com");
    expect(parsed.teams[0].players.map((p) => p.name)).toEqual(["John"]);
    expect(parsed.warnings).toEqual(["Line 3: Johnny is already listed for Team A (line 2), so it was skipped."]);
  });

  it("keeps a player on the first team only (one team per tournament)", () => {
    const parsed = wizard("team_name,player_name,email\nTeam A,John,john@x.com\nTeam B,John,john@x.com\nTeam B,Ann,ann@x.com");
    expect(parsed.teams.map((t) => t.players.map((p) => p.name))).toEqual([["John"], ["Ann"]]);
    expect(parsed.warnings).toEqual([
      "Line 3: John is already on Team A (line 2); a player can be on one team only, so it was skipped.",
    ]);
  });

  it("compares by name only when there is no email", () => {
    const parsed = wizard("team_name,player_name,email\nTeam A,Rahul  Kumar,\nTeam A,rahul kumar,\nTeam A,Rahul Kumar,rk1@x.com\nTeam B,Rahul Kumar,rk2@x.com");
    expect(parsed.teams.map((t) => t.players.length)).toEqual([2, 1]);
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings[0]).toMatch(/^Line 3: rahul kumar is already listed for Team A \(line 2\)/);
  });
});

describe("parseTeamRosterCsv: gender column", () => {
  it("reads M/F and common spellings, and leaves anything else blank with a warning", () => {
    const parsed = wizard("team_name,player_name,email,gender\nT,A,,M\nT,B,,female\nT,C,,W\nT,D,,Male\nT,E,,\nT,F,,X\nT,G,,n/a");
    expect(parsed.teams[0].players.map((p) => p.gender)).toEqual(["Male", "Female", "Female", "Male", null, null, null]);
    expect(parsed.warnings).toEqual(['Line 7: gender "X" is not M or F, so it was left blank.']);
    expect(rosterGenderCounts(parsed.teams[0].players)).toEqual({ male: 2, female: 2, unknown: 3 });
  });

  it("never reads the gender column as a role or a short name", () => {
    const parsed = parseTeamRosterCsv("team_name,player_name,email,gender\nTeam Alpha,John Doe,john@gmail.com,M");
    const [team] = parsed.teams;
    expect(team.shortName).toBe("ALPHA");
    expect(team.players[0]).toMatchObject({ name: "John Doe", role: "PLAYER", gender: "Male" });
  });
});

describe("parseTeamRosterCsv: header handling", () => {
  it("finds columns by header name in any order and spelling", () => {
    const parsed = parseTeamRosterCsv("Email,GENDER,Player Name,Team Name,Role\nj@x.com,F,Jo,Team Z,vice captain");
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.teams[0]).toMatchObject({ name: "Team Z", shortName: "Z" });
    expect(parsed.teams[0].players[0]).toMatchObject({ name: "Jo", email: "j@x.com", gender: "Female", role: "VICE_CAPTAIN" });
  });

  it("uses the caller's column order when there is no header row", () => {
    const parsed = wizard("Team Alpha,John Doe,john@gmail.com,M\nTeam Alpha,Jane,,F");
    expect(parsed.hasHeader).toBe(false);
    expect(parsed.teams[0].players.map((p) => [p.name, p.email, p.gender])).toEqual([
      ["John Doe", "john@gmail.com", "Male"],
      ["Jane", "", "Female"],
    ]);
  });

  it("does not take a first data row that mentions a team for a header", () => {
    const parsed = parseTeamRosterCsv("Team Alpha,TA,Alice,alice@x.com,CAPTAIN\nTeam Alpha,TA,Bob,bob@x.com,PLAYER");
    expect(parsed.hasHeader).toBe(false);
    expect(parsed.teams[0].players.map((p) => p.name)).toEqual(["Alice", "Bob"]);
  });

  it("skips a header without player columns and reads the rows by position", () => {
    const parsed = parseTeamRosterCsv("Team,Code,Contact,Position\nPhysics,PHY,a@x.com,CAPTAIN");
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.teams[0]).toMatchObject({ name: "Physics", shortName: "PHY" });
    expect(parsed.teams[0].players[0]).toMatchObject({ email: "a@x.com", role: "CAPTAIN" });
  });
});

describe("parseTeamRosterCsv: the Teams tab's original layout (no header)", () => {
  it("reads Team, Short, Player, Email, Role", () => {
    const parsed = parseTeamRosterCsv("Physics Smashers,PHY,Dr. Raman,captain@iisc.ac.in,CAPTAIN\nPhysics Smashers,PHY,Student One,player1@iisc.ac.in,PLAYER");
    expect(parsed.teams).toEqual([
      {
        name: "Physics Smashers",
        shortName: "PHY",
        players: [
          { name: "Dr. Raman", nameFromEmail: false, email: "captain@iisc.ac.in", role: "CAPTAIN", gender: null, line: 1 },
          { name: "Student One", nameFromEmail: false, email: "player1@iisc.ac.in", role: "PLAYER", gender: null, line: 2 },
        ],
      },
    ]);
  });

  it("reads Team, Short, Email, Role and names the player from the email", () => {
    const parsed = parseTeamRosterCsv("Team Name, Short Name, Email, Role\nPhysics Smashers, PHY, john.doe@iisc.ac.in, MANAGER\nPhysics Smashers, PHY, ann@iisc.ac.in");
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.teams[0].players.map((p) => [p.name, p.email, p.role, p.nameFromEmail])).toEqual([
      ["John Doe", "john.doe@iisc.ac.in", "MANAGER", true],
      ["Ann", "ann@iisc.ac.in", "PLAYER", true],
    ]);
  });

  it("skips rows with fewer than three columns, and treats unknown roles as players", () => {
    const parsed = parseTeamRosterCsv("Physics,PHY\nPhysics,PHY,a@x.com,COACH");
    expect(parsed.teams[0].players[0]).toMatchObject({ email: "a@x.com", role: "PLAYER" });
    expect(parsed.warnings).toEqual([
      "Line 1: needs at least Team Name, Short Name and Email, so it was skipped.",
      'Line 2: role "COACH" is not CAPTAIN, VICE_CAPTAIN, MANAGER or PLAYER, so they are added as a player.',
    ]);
  });

  it("notes a team with more than one captain (the last one listed wins)", () => {
    const parsed = parseTeamRosterCsv("T,T,a@x.com,CAPTAIN\nT,T,b@x.com,captain");
    expect(parsed.warnings).toEqual(["T has 2 captains (lines 1, 2); the last one listed becomes captain."]);
  });
});

describe("uniqueShortName", () => {
  it("numbers a taken name within five characters", () => {
    expect(uniqueShortName("Alpha", new Set())).toBe("ALPHA");
    expect(uniqueShortName("Alpha", new Set(["ALPHA"]))).toBe("ALPH2");
    expect(uniqueShortName("Physics Smashers", new Set(["PHYSI"]))).toBe("PS");
    expect(uniqueShortName("x", new Set(["X"]), "x")).toBe("X2");
    expect(uniqueShortName("???", new Set())).toBe("TEAM");
  });
});

describe("rosterSizeWarnings", () => {
  it("flags teams over the roster limit or under the minimum", () => {
    const team = (name: string, n: number) => ({
      name,
      shortName: name,
      players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, nameFromEmail: false, email: "", role: "PLAYER" as const, gender: null, line: i + 1 })),
    });
    expect(rosterSizeWarnings([team("A", 11), team("B", 1), team("C", 4)], 4, 10)).toEqual([
      "A has 11 players; the roster limit is 10.",
      "B has 1 player; the minimum is 4.",
    ]);
    expect(rosterSizeWarnings([team("A", 11)], 0, 0)).toEqual([]);
  });
});

describe("matchPlayerByName", () => {
  const directory = [
    { id: "1", full_name: "John Doe", is_guest: false },
    { id: "2", full_name: "john  doe", is_guest: true },
    { id: "3", full_name: "Rahul Kumar", is_guest: false },
    { id: "4", full_name: "Rahul Kumar", is_guest: null },
    { id: "5", full_name: null },
  ];

  it("matches one registered member by exact name, ignoring case, extra spaces and guests", () => {
    expect(matchPlayerByName(directory, " JOHN   DOE ")).toEqual({ id: "1", ambiguous: false });
  });

  it("does not guess between two members with the same name", () => {
    expect(matchPlayerByName(directory, "Rahul Kumar")).toEqual({ id: null, ambiguous: true });
  });

  it("does not match partial names or blanks", () => {
    expect(matchPlayerByName(directory, "John")).toEqual({ id: null, ambiguous: false });
    expect(matchPlayerByName(directory, "")).toEqual({ id: null, ambiguous: false });
  });
});

describe("rosterNameKey", () => {
  it("compares a guest profile's name without the (Guest) the import adds", () => {
    expect(rosterNameKey("Sam  Lee (Guest)")).toBe(rosterNameKey("sam lee"));
  });
});
