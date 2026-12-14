import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Every way the engine can reach the server, as spies.
const net = vi.hoisted(() => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  return {
    channel,
    supabase: {
      from: vi.fn(() => ({ insert: vi.fn(() => Promise.resolve({})), upsert: vi.fn(() => Promise.resolve({})) })),
      rpc: vi.fn(),
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
    },
    MatchService: {
      upsertLiveMatch: vi.fn(() => Promise.resolve()),
      removeLiveMatch: vi.fn(() => Promise.resolve()),
      flushLiveMatches: vi.fn(() => Promise.resolve()),
    },
    matchService: {
      getLiveMatchesFromSiteData: vi.fn(() => Promise.resolve({})),
      requestLiveMatchTakeover: vi.fn(),
      transferMatchScorer: vi.fn(),
      setTournamentMatchResultNote: vi.fn(() => Promise.resolve()),
    },
    tournamentService: {
      startTournamentMatchChecked: vi.fn(),
      submitTournamentMatch: vi.fn(),
      fetchTournamentMatchConflictContext: vi.fn(),
    },
    umpireService: {
      pushMatchAlert: vi.fn(() => Promise.resolve()),
      invokePushLiveScore: vi.fn(() => Promise.resolve({ total: 0 })),
      fetchLiveMatchesRegistry: vi.fn(() => Promise.resolve({})),
      saveLiveMatchesRegistry: vi.fn(() => Promise.resolve()),
      resetMatchToScheduled: vi.fn(() => Promise.resolve()),
      upsertLiveMatch: vi.fn(() => Promise.resolve()),
    },
    sideEffects: vi.fn(),
  };
});
const toast = vi.hoisted(() => {
  const t = vi.fn() as ReturnType<typeof vi.fn> & Record<string, ReturnType<typeof vi.fn>>;
  for (const k of ["error", "success", "info", "warning", "dismiss"]) t[k] = vi.fn();
  return t;
});

vi.mock("@/lib/supabase", () => ({ supabase: net.supabase }));
vi.mock("@/services/matchService", () => ({ MatchService: net.MatchService, ...net.matchService }));
vi.mock("@/services/tournamentService", () => net.tournamentService);
vi.mock("@/services/umpireService", () => ({ umpireService: net.umpireService }));
vi.mock("@/lib/umpire/tournamentResultSideEffects", () => ({ runTournamentResultSideEffects: net.sideEffects }));
vi.mock("@/lib/umpire/umpireEffects", () => ({
  playPointEffect: vi.fn(),
  playMilestoneEffect: vi.fn(),
  playMatchWonEffect: vi.fn(),
}));
vi.mock("@/lib/widgetManager", () => ({ WidgetManager: { updateWidget: vi.fn(() => Promise.resolve()) } }));
vi.mock("@capacitor/preferences", () => ({
  Preferences: { get: vi.fn(async () => ({ value: null })), set: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
}));
vi.mock("@capacitor/app", () => ({ App: { addListener: vi.fn(async () => ({ remove: vi.fn() })) } }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    session: { user: { id: "u1", email: "u1@example.com" } },
    profile: { id: "u1", full_name: "New Umpire", role: "player" },
    isUmpire: false,
    isAdmin: false,
  }),
}));
vi.mock("@/contexts/ConfirmContext", () => ({ useConfirm: () => ({ confirm: vi.fn(async () => true) }) }));
vi.mock("@/hooks/usePlayers", () => ({
  usePlayers: () => ({ data: [] }),
  usePlayerBuddies: () => ({ data: [] }),
}));

import { PracticeScreen } from "./PracticeScreen";
import { UmpireEngine } from "../UmpireEngine";
import { buildPracticeMatch } from "@/lib/umpirePractice";
import { useUmpireStore } from "@/store/umpireStore";

function expectNoServerWrites() {
  expect(net.MatchService.upsertLiveMatch).not.toHaveBeenCalled();
  expect(net.MatchService.removeLiveMatch).not.toHaveBeenCalled();
  expect(net.MatchService.flushLiveMatches).not.toHaveBeenCalled();
  expect(net.supabase.from).not.toHaveBeenCalled();
  expect(net.supabase.rpc).not.toHaveBeenCalled();
  expect(net.supabase.channel).not.toHaveBeenCalled();
  expect(net.tournamentService.submitTournamentMatch).not.toHaveBeenCalled();
  expect(net.tournamentService.startTournamentMatchChecked).not.toHaveBeenCalled();
  expect(net.umpireService.pushMatchAlert).not.toHaveBeenCalled();
  expect(net.umpireService.invokePushLiveScore).not.toHaveBeenCalled();
  expect(net.umpireService.saveLiveMatchesRegistry).not.toHaveBeenCalled();
  expect(net.umpireService.resetMatchToScheduled).not.toHaveBeenCalled();
  expect(net.umpireService.upsertLiveMatch).not.toHaveBeenCalled();
  expect(net.matchService.transferMatchScorer).not.toHaveBeenCalled();
  expect(net.matchService.requestLiveMatchTakeover).not.toHaveBeenCalled();
  expect(net.sideEffects).not.toHaveBeenCalled();
}

const point = (name: string) => fireEvent.click(screen.getByRole("button", { name: `Add point for ${name}` }));

describe("umpire practice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUmpireStore.getState().reset();
  });

  it("scores a whole match on the real engine without writing anything", async () => {
    render(<PracticeScreen />);
    expect(screen.getAllByText("Practice: nothing is saved").length).toBeGreaterThan(0);

    point("Asha");
    expect(useUmpireStore.getState().match?.t1.score).toBe(1);
    expect(screen.getByText(/serves from the left service court/)).toBeInTheDocument();

    // Buttons that talk to the server themselves are not offered in practice:
    // Push Score would send the score to everyone's phones.
    expect(screen.queryByRole("button", { name: /push score/i })).toBeNull();

    // Two games to Asha's side: the match finishes and "saves" nowhere.
    for (let i = 1; i < 21; i++) point("Asha");
    expect(useUmpireStore.getState().match?.t1.games).toBe(1);
    for (let i = 0; i < 21; i++) point("Asha");
    await act(async () => {});
    expect(useUmpireStore.getState().match?.status).toBe("finished");
    expect(useUmpireStore.getState().hasSaved).toBe(true);

    expectNoServerWrites();
  });

  it("a real (non-practice) engine does broadcast, so the spies above are wired", async () => {
    const sample = buildPracticeMatch({ doubles: false, userId: "u1", userName: "New Umpire", newId: () => "real" });
    render(
      <UmpireEngine userId="u1" userEmail="u1@example.com" userName="New Umpire" initialMatchState={sample} onClose={() => {}} />,
    );
    point("Asha");
    await act(async () => {});
    expect(net.MatchService.upsertLiveMatch).toHaveBeenCalled();
  });

  it("the quiz runs from the practice screen", () => {
    render(<PracticeScreen />);
    fireEvent.click(screen.getByRole("tab", { name: /quiz/i }));
    expect(screen.getByText("Question 1 of 8")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "The left service court" }));
    expect(screen.getByText("Right.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    expect(screen.getByText("Question 2 of 8")).toBeInTheDocument();
  });
});
