import { describe, expect, it } from "vitest";
import {
  atCourt,
  buildReadinessBoard,
  buildReadinessContext,
  courtsPlayersAreAt,
  nextUpForCourts,
  suggestCourts,
  type CheckinRow,
  type ReadinessMatch,
} from "@/lib/matchReadiness";
import { categoryAudience, messageTemplates } from "@/lib/messageAudience";
import { checkinQrUrl, matchesToShift } from "@/components/checkin/CourtTools";
import { courtCheckinPath } from "@/lib/tournamentRoutes";
import { appPathFromUrl } from "@/lib/deepLink";
import { migrationBody, parseArgs, pendingMigrations, releaseNotes } from "../../../scripts/ship.mjs";

const NOW = Date.parse("2026-12-06T05:00:00.000Z"); // 10:30 am IST
const iso = (mins: number) => new Date(NOW + mins * 60_000).toISOString();

function match(id: string, o: Partial<ReadinessMatch> = {}): ReadinessMatch {
  return {
    id,
    status: "scheduled",
    match_code: id.toUpperCase(),
    category: "MS",
    round: 1,
    match_number: 1,
    scheduled_at: iso(0),
    started_at: null,
    ended_at: null,
    court_number: null,
    team1_label: "A",
    team2_label: "B",
    player1_id: "a",
    player2_id: "b",
    player3_id: null,
    player4_id: null,
    ...o,
  };
}

function here(player: string, o: Partial<CheckinRow> = {}): CheckinRow {
  return {
    tournament_id: "t",
    player_id: player,
    state: "here",
    checked_in_at: iso(-20),
    here_since: iso(-20),
    break_until: null,
    break_started_at: null,
    checked_in_by: player,
    expires_at: iso(200),
    ...o,
  };
}

describe("court QR presence", () => {
  it("knows which court a player scanned, until their next match ends or they take a break", () => {
    const done = match("old", { status: "completed", player1_id: "a", player2_id: "z", ended_at: iso(-30), court_number: "2" });
    const ctx = buildReadinessContext([done], [here("a", { at_court: "3", at_court_since: iso(-10) })], { now: NOW });
    expect(atCourt(ctx, "a")).toBe("3");

    const stale = buildReadinessContext([done], [here("a", { at_court: "3", at_court_since: iso(-40) })], { now: NOW });
    expect(atCourt(stale, "a")).toBeNull();

    const onBreak = buildReadinessContext([], [here("a", { at_court: "3", at_court_since: iso(-5), state: "break", break_until: null })], { now: NOW });
    expect(atCourt(onBreak, "a")).toBeNull();
  });

  it("suggests the court a ready match's players are standing at", () => {
    const m1 = match("m1", { court_number: "1" });
    const ctx = buildReadinessContext(
      [m1],
      [here("a", { at_court: "C2", at_court_since: iso(-3) }), here("b", { at_court: "2", at_court_since: iso(-2) })],
      { now: NOW },
    );
    const prefer = courtsPlayersAreAt(ctx, [m1]);
    expect(prefer).toEqual({ m1: "2" });
    expect(suggestCourts([m1], ["1", "2"], prefer)).toEqual({ m1: "2" });
    expect(suggestCourts([m1], ["1", "2"])).toEqual({ m1: "1" });
  });
});

describe("nextUpForCourts", () => {
  it("puts ready matches first, then the next playable match booked on that court", () => {
    const ready = match("ready", { court_number: "1", scheduled_at: iso(30), player1_id: "a", player2_id: "b" });
    // Entrants without app accounts: no player ids, names only.
    const unlinked = match("unlinked", { court_number: "2", scheduled_at: iso(-10), player1_id: null, player2_id: null, team1_label: "Ravi", team2_label: "Sunil" });
    const waitsFor = match("waits", { court_number: "2", scheduled_at: iso(-20), player1_id: null, player2_id: null, team1_label: "Winner of MS_RD1_01", team2_label: "Kiran" });
    const bye = match("bye", { court_number: "3", player1_id: null, player2_id: null, team1_label: "Abhi", team2_label: "Buffer Player" });
    const ctx = buildReadinessContext([ready, unlinked, waitsFor, bye], [here("a"), here("b")], { now: NOW });
    const board = buildReadinessBoard(ctx);
    const up = nextUpForCourts(ctx, board, ["1", "2", "3"]);
    expect(up["1"]).toMatchObject({ ready: true });
    expect(up["1"]?.match.id).toBe("ready");
    expect(up["2"]?.match.id).toBe("unlinked");
    expect(up["2"]?.ready).toBe(false);
    // A bye isn't played and a "Winner of" side isn't known yet.
    expect(up["3"]).toBeNull();
  });

  it("never suggests one match for two courts, and skips players who are on court", () => {
    const live = match("live", { status: "in_progress", court_number: "4", player1_id: "c", player2_id: "d" });
    const busy = match("busy", { player1_id: "c", player2_id: "e", team1_label: "C", team2_label: "E" });
    const free1 = match("free1", { player1_id: null, player2_id: null, team1_label: "X", team2_label: "Y" });
    const ctx = buildReadinessContext([live, busy, free1], [], { now: NOW });
    const up = nextUpForCourts(ctx, buildReadinessBoard(ctx), ["1", "2"]);
    expect(up["1"]?.match.id).toBe("free1");
    expect(up["2"]).toBeNull();
  });
});

describe("running late", () => {
  it("moves only today's waiting matches on the chosen court", () => {
    const rows = [
      match("a", { court_number: "C1", scheduled_at: iso(60) }),
      match("b", { court_number: "1", scheduled_at: iso(-30) }),
      match("c", { court_number: "2", scheduled_at: iso(60) }),
      match("d", { court_number: "1", status: "in_progress", scheduled_at: iso(-10), started_at: iso(-10) }),
      match("e", { court_number: "1", scheduled_at: "2026-12-05T10:00:00.000Z" }),
      match("f", { court_number: "1", scheduled_at: null }),
    ];
    expect(matchesToShift(rows, "1", NOW).map((m) => m.id)).toEqual(["a", "b"]);
    expect(matchesToShift(rows, null, NOW).map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
});

describe("check-in QR code", () => {
  it("is one link for the venue that opens the check-in page in the app", () => {
    const url = checkinQrUrl("t-1");
    expect(url).toBe("https://iiscshuttlers.github.io/IIScBadmintonClub/tournaments/t-1/court");
    expect(appPathFromUrl(url)).toBe(courtCheckinPath("t-1"));
    // Older per-court codes still open the same page with the court set.
    expect(courtCheckinPath("t-1", "3")).toBe("/tournaments/t-1/court/3");
  });
});

describe("category messages", () => {
  it("reaches entrants, partners and drawn players of one category, and counts entries without accounts", () => {
    const res = categoryAudience(
      "MD",
      [
        { category: "MD", player_id: "p1", partner_id: "p2" },
        { category: "MD", player_id: null, partner_id: null },
        { category: "MS", player_id: "p9", partner_id: null },
      ],
      [{ category: "MD", player1_id: "p3", player2_id: "p1", player3_id: null, player4_id: null }],
    );
    expect(res.recipients.sort()).toEqual(["p1", "p2", "p3"]);
    expect(res.unlinked).toBe(1);
  });

  it("names the category in templates", () => {
    const [starts] = messageTemplates("Men's Doubles");
    expect(starts.title).toBe("Men's Doubles starts soon");
    expect(starts.body).toContain("Men's Doubles matches start at [time]");
    expect(messageTemplates(null)[0].title).toBe("Play starts soon");
  });
});

describe("ship script", () => {
  it("strips BEGIN/COMMIT and CRLF from a migration", () => {
    expect(migrationBody("-- x\r\nBEGIN;\r\nSELECT 1;\r\nCOMMIT;\r\n")).toBe("-- x\nSELECT 1;\n");
  });

  it("gives release.mjs real line breaks, also for a typed backslash-n", () => {
    expect(releaseNotes("One" + String.fromCharCode(92) + "nTwo\r\nThree")).toBe("One\nTwo\nThree");
  });

  it("lists unrecorded migrations oldest first", () => {
    const files = ["20261206100000_b.sql", "20261205160000_a.sql", "20261201000000_old.sql", "README.md"];
    expect(pendingMigrations(files, ["20261201000000"]).map((m: { version: string }) => m.version)).toEqual(["20261205160000", "20261206100000"]);
  });

  it("needs a title to open a PR and a release to roll out", () => {
    expect(() => parseArgs([])).toThrow(/--title/);
    expect(() => parseArgs(["--skip-pr", "--rollout"])).toThrow(/--release/);
    expect(parseArgs(["--title", "x", "--include", "20261201000000", "--dry-run"])).toMatchObject({ title: "x", include: ["20261201000000"], dryRun: true });
  });
});
