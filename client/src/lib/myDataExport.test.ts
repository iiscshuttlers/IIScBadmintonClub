import { describe, expect, it, vi } from "vitest";
import {
  buildMyDataExport,
  mentionedPlayerIds,
  myDataFileName,
  myDataJson,
  myDataSources,
  type TableRead,
  type TableReader,
} from "./myDataExport";
import { selectsPrivatePlayerColumns } from "./playerColumns";

const ME = "11111111-1111-1111-1111-111111111111";
const LOGIN = "22222222-2222-2222-2222-222222222222";
const RIVAL = "33333333-3333-3333-3333-333333333333";
const PARTNER = "44444444-4444-4444-4444-444444444444";

type Tables = Record<string, unknown[] | { error: { message: string; code?: string } }>;

/** A fake database: filters rows the way PostgREST would for the filters the export uses. */
function fakeReader(tables: Tables): TableReader & { calls: TableRead[] } {
  const calls: TableRead[] = [];
  const reader = (async (r: TableRead) => {
    calls.push(r);
    const t = tables[r.table];
    if (t === undefined) return { data: null, error: { message: "relation does not exist", code: "PGRST205" } };
    if (!Array.isArray(t)) return { data: null, error: t.error };
    const rows = t.filter((row) => {
      const rec = row as Record<string, unknown>;
      const f = r.filter;
      if (f.kind === "eq") return rec[f.column] === f.value;
      if (f.kind === "in") return f.values.includes(rec[f.column] as string);
      // or: "a.eq.X,b.eq.Y", "requested_by.in.(X,Y),player_ids.cs.{X}"
      return f.expression.split(/,(?![^(]*\))/).some((part) => {
        const [col, op, ...rest] = part.split(".");
        const val = rest.join(".");
        if (op === "eq") return rec[col] === val;
        if (op === "in") return val.replace(/[()]/g, "").split(",").includes(rec[col] as string);
        if (op === "cs") return Array.isArray(rec[col]) && (rec[col] as string[]).includes(val.replace(/[{}]/g, ""));
        return false;
      });
    });
    return { data: rows.slice(r.range[0], r.range[1] + 1), error: null };
  }) as TableReader & { calls: TableRead[] };
  reader.calls = calls;
  return reader;
}

const NOW = new Date("2026-12-21T19:00:00Z"); // 22 Dec, 00:30 IST

function baseTables(): Tables {
  return {
    players: [
      { id: ME, full_name: "Me Myself", pref_receive_push: true, pref_receive_email: false, default_match_reminder_mins: 15 },
      { id: RIVAL, full_name: "Rita Rival" },
      { id: PARTNER, full_name: "Pat Partner" },
    ],
    tournament_participants: [
      { id: "e1", tournament_id: "t1", category: "MD", player_id: ME, partner_id: PARTNER },
      { id: "e2", tournament_id: "t1", category: "MS", player_id: RIVAL, partner_id: null },
    ],
    tournament_matches: [
      { id: "m1", player1_id: ME, player2_id: RIVAL, player3_id: null, player4_id: null, score: "21-10, 21-12" },
      { id: "m2", player1_id: RIVAL, player2_id: PARTNER, player3_id: null, player4_id: null, score: "21-1" },
    ],
    notifications: [
      { id: "n1", user_id: LOGIN, title: "Match called" },
      { id: "n2", user_id: ME, title: "Result" },
      { id: "n3", user_id: RIVAL, title: "Not mine" },
    ],
    user_player_subscriptions: [{ user_id: LOGIN, player_id: RIVAL }],
    private_player_notes: [
      { author_id: ME, player_id: RIVAL, body: "Weak backhand clears" },
      { author_id: RIVAL, player_id: ME, body: "Someone else's note" },
    ],
    user_blocks: [{ blocker_id: RIVAL, blocked_id: ME }],
    user_feedback: { error: { message: "permission denied for table user_feedback", code: "42501" } },
    player_endorsements: { error: { message: "boom", code: "XX000" } },
  };
}

describe("buildMyDataExport", () => {
  it("collects only the member's own rows, under both their player and login ids", async () => {
    const read = fakeReader(baseTables());
    const data = await buildMyDataExport({ authUserId: LOGIN, playerId: ME, read, fetchOwnPrivate: async () => null, now: NOW });

    expect(data.tournamentEntries.entries).toEqual([expect.objectContaining({ id: "e1" })]);
    expect(data.matches.matches).toEqual([expect.objectContaining({ id: "m1" })]);
    expect(data.notifications.map((n) => (n as { id: string }).id).sort()).toEqual(["n1", "n2"]);
    expect(data.followsAndAlerts.followedPlayers).toEqual([{ user_id: LOGIN, player_id: RIVAL }]);
    expect(data.privateNotes).toEqual([{ author_id: ME, player_id: RIVAL, body: "Weak backhand clears" }]);
    // Someone else blocking me is theirs, not mine.
    expect(data.other.blockedPlayers).toEqual([]);
  });

  it("adds the member's own contact details and alert settings, and names the other players", async () => {
    const data = await buildMyDataExport({
      authUserId: LOGIN,
      playerId: ME,
      read: fakeReader(baseTables()),
      fetchOwnPrivate: async () => ({ email: "me@example.org", iisc_email: null, contact_number: "999", sr_number: null }),
      now: NOW,
    });
    expect(data.profile).toMatchObject({ id: ME, full_name: "Me Myself", email: "me@example.org", contact_number: "999" });
    expect(data.alertPreferences).toEqual({ pref_receive_push: true, pref_receive_email: false, default_match_reminder_mins: 15 });
    expect(data.playerNames).toEqual({ [RIVAL]: "Rita Rival", [PARTNER]: "Pat Partner" });
    expect(data.about).toMatchObject({ playerId: ME, accountId: LOGIN, generatedAt: expect.stringContaining("IST") });
  });

  it("skips tables the server doesn't have, lists unreadable ones and failed reads", async () => {
    const data = await buildMyDataExport({ authUserId: LOGIN, playerId: ME, read: fakeReader(baseTables()), fetchOwnPrivate: async () => null, now: NOW });
    // e.g. tie_lineup_watchers isn't in the fake database: quietly absent.
    expect(data.followsAndAlerts).not.toHaveProperty("lineupWatches");
    expect(data.couldNotRead).toEqual(["Endorsements you gave: boom", "Endorsements you received: boom"]);
    expect(data.notIncluded.some((l) => l.includes("Reschedule requests"))).toBe(true);
    expect(data.notIncluded).toContain("App feedback: kept by the club and not readable from the app.");
    expect(data.other).not.toHaveProperty("appFeedback");
  });

  it("survives a failing contact-details lookup", async () => {
    const data = await buildMyDataExport({
      authUserId: LOGIN,
      playerId: ME,
      read: fakeReader(baseTables()),
      fetchOwnPrivate: vi.fn().mockRejectedValue(new Error("offline")),
      now: NOW,
    });
    expect(data.profile).toMatchObject({ id: ME });
    expect(data.profile).not.toHaveProperty("email");
  });

  it("reads long tables page by page", async () => {
    const many = Array.from({ length: 2500 }, (_, i) => ({ id: `n${i}`, user_id: ME }));
    const read = fakeReader({ ...baseTables(), notifications: many });
    const data = await buildMyDataExport({ authUserId: LOGIN, playerId: ME, read, fetchOwnPrivate: async () => null, now: NOW });
    expect(data.notifications).toHaveLength(2500);
    expect(read.calls.filter((c) => c.table === "notifications").map((c) => c.range)).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });
});

describe("myDataSources", () => {
  const sources = myDataSources(LOGIN, ME);

  it("never selects every column or another player's contact details", () => {
    for (const s of sources) {
      expect(s.columns, s.table).not.toMatch(/(^|[\s,(])\*([\s,)]|$)/);
      expect(selectsPrivatePlayerColumns(s.columns), s.table).toBe(false);
      expect(s.columns, s.table).not.toMatch(/\b(token|claim_contact|claim_contact_info|phone|email)\b/);
    }
  });

  it("covers the delete-account checklist", () => {
    const tables = new Set(sources.map((s) => s.table));
    for (const t of [
      "players",
      "tournament_participants",
      "tournament_matches",
      "notifications",
      "user_player_subscriptions",
      "user_tournament_subscriptions",
      "private_player_notes",
      "find_lost_posts",
      "user_push_tokens",
    ]) {
      expect(tables.has(t), t).toBe(true);
    }
  });

  it("filters every read to the member's ids", () => {
    for (const s of sources) {
      const text = JSON.stringify(s.filter);
      expect(text.includes(ME) || text.includes(LOGIN), s.key).toBe(true);
    }
  });
});

describe("helpers", () => {
  it("names the file with the IST date", () => {
    expect(myDataFileName(NOW)).toBe("iisc-badminton-my-data-2026-12-22.json");
  });

  it("writes indented JSON ending in a newline", () => {
    const text = myDataJson({ about: { app: "x" } } as never);
    expect(text).toBe('{\n  "about": {\n    "app": "x"\n  }\n}\n');
  });

  it("finds other players mentioned in rows, not the member", () => {
    expect(mentionedPlayerIds([[{ player1_id: ME, player2_id: RIVAL }], [{ blocked_id: PARTNER }, null]], [ME, LOGIN])).toEqual([RIVAL, PARTNER].sort());
  });
});
