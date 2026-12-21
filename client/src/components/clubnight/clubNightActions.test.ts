import { beforeEach, describe, expect, it, vi } from "vitest";
import { seededRng, type ClubNightEntry } from "@/lib/clubNight";

const calls = vi.hoisted(() => ({
  created: [] as Record<string, unknown>[],
  officials: [] as unknown[],
  inserted: [] as Record<string, unknown>[][],
  walkovers: [] as unknown[],
  lifecycle: [] as unknown[],
  saves: [] as unknown[],
  deletes: [] as string[],
  drawn: [] as { category: string; match_code: string }[],
  failCreateWith: null as null | { code: string; message: string },
  failLive: null as null | Error,
  failDelete: false,
}));

vi.mock("@/services/tournamentService", () => ({
  tournamentService: {
    createTournament: async (row: Record<string, unknown>) => {
      if (calls.failCreateWith && "club_night" in row) throw calls.failCreateWith;
      calls.created.push(row);
      return { id: "t-new", ...row };
    },
    assignTournamentOfficial: async (p: unknown) => void calls.officials.push(p),
    fetchTournamentParticipants: async () => [],
    fetchTournamentMatchCodes: async () => calls.drawn,
    createTournamentMatches: async (rows: Record<string, unknown>[]) => {
      calls.inserted.push(rows);
      return rows.map((r, i) => ({ ...r, id: `m${i}`, status: "scheduled" }));
    },
    recordTournamentWalkover: async (p: unknown) => void calls.walkovers.push(p),
    transitionTournamentLifecycle: async (id: string, action: string) => {
      if (calls.failLive) throw calls.failLive;
      calls.lifecycle.push([id, action]);
    },
    deleteTournamentParticipant: async (id: string) => {
      if (calls.failDelete) throw new Error("permission denied");
      calls.deletes.push(id);
    },
  },
}));

vi.mock("@/services/tournament/registrationEntries", () => ({
  isRegistrationFlagOn: () => true,
  fetchRegistrationEntries: async () => [],
  fetchOrganiserRegistration: async () => ({ waitlist: [], withdrawals: [], backup: {} }),
  promoteFromWaitlist: async () => ({ moved_up: 0 }),
  organiserRemoveEntry: async () => ({ status: "removed" }),
  organiserSaveEntry: async (args: unknown) => {
    calls.saves.push(args);
    return { status: "saved" };
  },
}));

import { createClubNight, goLiveMessage, makeClubNightDraw, savePairs } from "./clubNightActions";

const e = (id: string, category: string, partner = false): ClubNightEntry => ({
  id,
  category,
  player_id: `p${id}`,
  partner_id: partner ? `q${id}` : null,
  display_name: partner ? `P${id} & Q${id}` : `P${id}`,
  player: { full_name: `P${id}` },
  partner: partner ? { full_name: `Q${id}` } : null,
});

const T = { id: "t1", status: "upcoming", require_app_registration: true, format_family: "OPEN_EVENT", categories: ["MS", "WS", "MD"] };

beforeEach(() => {
  for (const k of ["created", "officials", "inserted", "walkovers", "lifecycle", "saves", "deletes", "drawn"] as const) calls[k].length = 0;
  calls.failCreateWith = null;
  calls.failLive = null;
  calls.failDelete = false;
});

describe("createClubNight", () => {
  it("creates today's open event with the creator as Organizer", async () => {
    const res = await createClubNight({ name: "CN", venue: "Gym", categories: ["MS"], countsForElo: false }, { userId: "u1", isAdmin: false });
    expect(res).toEqual({ id: "t-new", flagged: true });
    expect(calls.created[0]).toMatchObject({ name: "CN", club_night: true, require_app_registration: true, status: "upcoming" });
    expect(calls.officials).toEqual([{ tournament_id: "t-new", user_id: "u1", role: "ORGANIZER", assigned_by: "u1" }]);
  });

  it("still works before the club_night column exists", async () => {
    calls.failCreateWith = { code: "PGRST204", message: "Could not find the 'club_night' column of 'tournaments' in the schema cache" };
    const res = await createClubNight({ name: "CN", venue: "Gym", categories: ["MS"], countsForElo: false }, { userId: "u1", isAdmin: false });
    expect(res.flagged).toBe(false);
    expect(calls.created[0]).not.toHaveProperty("club_night");
  });
});

describe("makeClubNightDraw", () => {
  it("draws the ready categories only, sends byes through and goes live", async () => {
    calls.drawn = [{ category: "WS", match_code: "WS_F_01" }];
    const entries = [e("1", "MS"), e("2", "MS"), e("3", "MS"), e("4", "WS"), e("5", "WS"), e("6", "MD", true), e("7", "MD")];
    const res = await makeClubNightDraw(T, entries, T.categories, seededRng(4));
    // WS already drawn, MD has a solo player: only MS.
    expect(res.drawn).toEqual([{ category: "MS", entries: 3 }]);
    expect(calls.inserted[0].every((r) => r.category === "MS")).toBe(true);
    expect(res.matches).toBe(3); // 4-draw: 2 semis (one a bye) + final
    expect(res.byes).toBe(1);
    expect(calls.walkovers).toHaveLength(1);
    expect(calls.lifecycle).toEqual([["t1", "start_play"]]);
    expect(res).toMatchObject({ live: true, liveError: null });
  });

  it("keeps the draw when going live is refused, and says why", async () => {
    calls.failLive = new Error("tournament_not_ready: Resolve partner assignments for 1 doubles/XD entry(ies)");
    const res = await makeClubNightDraw(T, [e("1", "MS"), e("2", "MS")], T.categories);
    expect(res.matches).toBe(1);
    expect(res.live).toBe(false);
    expect(res.liveError).toBe("Resolve partner assignments for 1 doubles/XD entry(ies)");
    expect(goLiveMessage(new Error("Cannot start_play tournament: Add a venue"))).toBe("Add a venue");
  });

  it("refuses when nothing is ready", async () => {
    await expect(makeClubNightDraw(T, [e("1", "MS")], T.categories)).rejects.toThrow(/No category is ready/);
  });
});

describe("savePairs", () => {
  it("gives the first player the partner, then removes the partner's own entry", async () => {
    const res = await savePairs("t1", "MD", [{ a: e("1", "MD"), b: e("2", "MD") }]);
    expect(res).toEqual({ saved: 1, refused: [], duplicates: [] });
    expect(calls.saves).toEqual([{ tournamentId: "t1", category: "MD", participantId: "1", playerId: "p1", partnerId: "p2" }]);
    expect(calls.deletes).toEqual(["2"]);
  });

  it("keeps going and names the partner when their solo entry can't be removed", async () => {
    calls.failDelete = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await savePairs("t1", "MD", [
      { a: e("1", "MD"), b: e("2", "MD") },
      { a: e("3", "MD"), b: e("4", "MD") },
    ]);
    expect(res).toEqual({ saved: 2, refused: [], duplicates: ["P2", "P4"] });
  });
});
