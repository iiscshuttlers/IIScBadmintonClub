import { describe, expect, it } from "vitest";
import { undoLastRallyPlan } from "./umpireMutations";
import type { BwfMatchState, PointLogEntry } from "@/types/umpire";
import { courtPillLabel, filterUpcomingMatches, queueCourts, type UpcomingFilters } from "@/components/umpire/umpireTournamentLogic";
import type { TournamentMatchForUmpire } from "@/components/umpire/UmpireTournamentTab";
import { buildAdminActionCards } from "@/lib/adminActions";
import { canHostSetup } from "@/components/events/HostSetupSections";
import { defaultTabFor, phaseOf } from "@/components/admin/ManagerNextStep";
import { withFreshTeamNames } from "./resumeMatch";

const entry = (team: PointLogEntry["team"], t1: number, t2: number, gameNum = 1): PointLogEntry => ({
  gameNum, team, t1Score: t1, t2Score: t2, serverTeam: 1, ts: 0,
});

const state = (o: Partial<Pick<BwfMatchState, "status" | "pointLog" | "setsHistory">> & { s1?: number; s2?: number; g1?: number; g2?: number } = {}) => ({
  status: o.status ?? "playing",
  pointLog: o.pointLog ?? [],
  setsHistory: o.setsHistory ?? [],
  t1: { p1Id: "a", p1Name: "A", score: o.s1 ?? 0, games: o.g1 ?? 0 },
  t2: { p1Id: "b", p1Name: "B", score: o.s2 ?? 0, games: o.g2 ?? 0 },
}) as Pick<BwfMatchState, "status" | "t1" | "t2" | "pointLog" | "setsHistory">;

describe("undoLastRallyPlan", () => {
  it("undoes the rally for the side that won it, whichever side that was", () => {
    expect(undoLastRallyPlan(state({ s1: 3, s2: 5, pointLog: [entry(1, 3, 4), entry(2, 3, 5)] }))).toEqual({ kind: "rally", team: 2 });
    expect(undoLastRallyPlan(state({ s1: 4, s2: 4, pointLog: [entry(2, 3, 4), entry(1, 4, 4)] }))).toEqual({ kind: "rally", team: 1 });
  });

  it("removes a let first (a let doesn't change the score)", () => {
    expect(undoLastRallyPlan(state({ s1: 2, s2: 1, pointLog: [entry(1, 2, 1), entry("let", 2, 1)] }))).toEqual({ kind: "let" });
  });

  it("undoes the game finish at 0-0 straight after a game", () => {
    expect(undoLastRallyPlan(state({ g1: 1, setsHistory: ["21-15"], pointLog: [entry(1, 21, 15)] }))).toEqual({ kind: "game" });
  });

  it("has nothing to undo at the start, or when the match isn't in play", () => {
    expect(undoLastRallyPlan(state())).toEqual({ kind: "none" });
    expect(undoLastRallyPlan(state({ status: "finished", s1: 21, pointLog: [entry(1, 21, 10)] }))).toEqual({ kind: "none" });
  });

  it("doesn't guess when a recovered match has a score but no log", () => {
    expect(undoLastRallyPlan(state({ s1: 7, s2: 4 }))).toEqual({ kind: "none" });
  });
});

let seq = 0;
const um = (o: Partial<TournamentMatchForUmpire> = {}): TournamentMatchForUmpire => {
  const n = ++seq;
  return {
    id: `m${n}`, tournament_id: "t1", tournament_name: "Open", category: "MS", match_code: `MS_${n}`,
    round_name: "R1", round: 1, match_number: n, player1_id: null, player3_id: null, team1_label: `P${n}a`,
    player2_id: null, player4_id: null, team2_label: `P${n}b`, court_number: null, scheduled_at: null,
    status: "scheduled", locked: false, points_to_win: 21, best_of_sets: 3, golden_point: 30, ...o,
  };
};
const all: UpcomingFilters = { status: "ALL", search: "", format: "ALL", court: "ALL" };

describe("umpire list courts and assignment", () => {
  it("groups the same court written as 1, C1 and Court 1, and drops placeholders", () => {
    const matches = [um({ court_number: "1" }), um({ court_number: "C1" }), um({ court_number: "Court 1" }), um({ court_number: "C10" }), um({ court_number: "C2" }), um({ court_number: "Court" })];
    expect(queueCourts(matches)).toEqual(["1", "2", "10"]);
    expect(courtPillLabel("1")).toBe("C1");
    expect(courtPillLabel("Main hall")).toBe("Main hall");
  });

  it("filters by court key whatever way the court was written", () => {
    const a = um({ court_number: "C1" });
    const b = um({ court_number: "1" });
    const c = um({ court_number: "C2" });
    expect(filterUpcomingMatches([a, b, c], { ...all, court: "1" }).map((m) => m.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("lists matches assigned to me first, but not finished ones", () => {
    const early = um({ scheduled_at: "2026-12-20T03:00:00Z" });
    const mine = um({ scheduled_at: "2026-12-20T06:00:00Z", umpired_by: "me" });
    const mineDone = um({ status: "completed", umpired_by: "me" });
    const order = filterUpcomingMatches([early, mineDone, mine], all, "me").map((m) => m.id);
    expect(order[0]).toBe(mine.id);
    expect(order.at(-1)).toBe(mineDone.id);
  });
});

describe("Needs attention queues", () => {
  const base = { tournaments: [], guestIdentities: 0, unsyncedOnThisDevice: 0 };

  it("adds a card per non-empty queue and leaves unknown (null) ones out", () => {
    const cards = buildAdminActionCards({
      ...base,
      queues: { pendingRegistrations: 3, pendingClaims: 0, unapprovedPlayers: null, newFeedback: 2, openReports: 1, failedDeliveries: 4 },
    });
    const kinds = cards.map((c) => c.kind);
    expect(kinds).toEqual(expect.arrayContaining(["pending_registrations", "new_feedback", "open_reports", "failed_deliveries"]));
    expect(kinds).not.toContain("pending_claims");
    expect(kinds).not.toContain("unapproved_players");
    expect(cards.find((c) => c.kind === "pending_registrations")?.count).toBe(3);
  });

  it("flags a draft that starts within the week, tomorrow as high", () => {
    const [card] = buildAdminActionCards({ ...base, queues: { draftsStartingSoon: [{ id: "t9", name: "Staff Cup", days: 1 }] } });
    expect(card.kind).toBe("draft_starting_soon");
    expect(card.severity).toBe("high");
    expect(card.title).toContain("tomorrow");
    expect(card.href).toContain("t9");
  });

  it("calls recent guests new guests, not identities to resolve", () => {
    const [card] = buildAdminActionCards({ ...base, guestIdentities: 2 });
    expect(card.title).toBe("2 new guests in the last 2 weeks");
  });
});

describe("organiser access", () => {
  it("gives the set-up tools to the creator and to organisers", () => {
    const t = { id: "t1", created_by: "creator" };
    expect(canHostSetup(t, "creator")).toBe(true);
    expect(canHostSetup(t, "someone")).toBe(false);
    expect(canHostSetup(t, "someone", true)).toBe(true);
    expect(canHostSetup(null, "someone", true)).toBe(false);
  });

  it("opens each tournament on the tab its phase needs", () => {
    expect(phaseOf("draft")).toBe("before");
    expect(phaseOf("active")).toBe("today");
    expect(phaseOf("completed")).toBe("after");
    expect(defaultTabFor("draft")).toBe("setup");
    expect(defaultTabFor("active")).toBe("today");
    expect(defaultTabFor("archived")).toBe("wrapup");
  });
});

describe("resume keeps the score and refreshes names", () => {
  it("changes only the names and the ids behind them", () => {
    const live = {
      id: "m1", umpireId: "u", umpireName: "U", isFriendly: false, category: "Doubles", pointsToWin: 21, bestOfSets: 3, goldenPoint: 30,
      t1: { p1Id: "", p1Name: "Old", score: 11, games: 1 }, t2: { p1Id: "", p1Name: "X", score: 9, games: 0 },
      serverTeam: 2, serverPlayerIndex: 1, receiverPlayerIndex: 0, t1LastServedBy: 0, t2LastServedBy: 1, endsSwapped: true,
      pointLog: [], status: "playing", setsHistory: ["21-18"],
    } as unknown as BwfMatchState;
    const out = withFreshTeamNames(live, {
      id: "m1", category: "MD", match_code: "MD_1", points_to_win: 21, best_of_sets: 3, golden_point: 30,
      player1_id: "p1", player2_id: null, player3_id: "p3", player4_id: null,
      team1_label: "Asha & Ravi", team2_label: null, status: "in_progress",
    });
    expect(out.t1.p1Name).toBe("Asha");
    expect(out.t1.p2Name).toBe("Ravi");
    expect(out.t1.p1Id).toBe("p1");
    expect(out.t1.score).toBe(11);
    expect(out.t2).toEqual(live.t2);
    expect(out.setsHistory).toEqual(["21-18"]);
    expect(out.serverTeam).toBe(2);
  });
});

import { computeDeductPoint } from "./umpireMutations";

describe("per-side minus", () => {
  const m = (pointLog: PointLogEntry[], s1: number, s2: number) => ({
    ...state({ s1, s2, pointLog }),
    pointsToWin: 21, bestOfSets: 3, goldenPoint: 30, endsSwapped: false,
    serverTeam: 2, serverPlayerIndex: 0, receiverPlayerIndex: 0, t1LastServedBy: 0, t2LastServedBy: 0,
  }) as unknown as BwfMatchState;

  it("on the side that won the last rally, removes that rally from the log", () => {
    const u = computeDeductPoint(m([entry(1, 1, 0), entry(2, 1, 1)], 1, 1), 2)!;
    expect(u.t2?.score).toBe(0);
    expect(u.pointLog).toHaveLength(1);
  });

  it("on the other side, only corrects the score and keeps the log and serve", () => {
    const u = computeDeductPoint(m([entry(1, 1, 0), entry(2, 1, 1)], 1, 1), 1)!;
    expect(u.t1?.score).toBe(0);
    expect(u.pointLog).toBeUndefined();
    expect(u.serverTeam).toBeUndefined();
  });
});
