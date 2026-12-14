import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { RankingsTab } from "./RankingsTab";
import { SeasonAwardsBlock } from "./SeasonAwardsBlock";
import type { SeasonStanding } from "@/lib/seasonRace";

const state = vi.hoisted(() => ({
  standings: null as SeasonStanding[] | null,
  earlier: ["old"] as string[] | null,
  picks: {} as Record<string, unknown>,
  isAdmin: false,
  saved: [] as unknown[],
}));

const st = (id: string, name: string, points: number, wins: number, titles = 0): SeasonStanding => ({
  player_id: id,
  full_name: name,
  avatar_url: null,
  points,
  wins,
  titles,
  finals: titles,
  entries: 2,
  tournaments: 1,
});

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: { id: "me" }, isAdmin: state.isAdmin }) }));
vi.mock("@/hooks/usePlayers", () => ({
  usePlayers: () => ({ data: [{ id: "x1", full_name: "Xena Spirit" }], isLoading: false, isPending: false }),
}));
vi.mock("@/hooks/queries/useRankingMovement", () => ({ useRankingMovement: () => ({ data: {}, isLoading: false }) }));
vi.mock("@/hooks/queries/useSeasonStandings", () => ({
  useSeasonStandings: () => ({ data: state.standings, isPending: false, isError: false }),
  useSeasonYears: () => ({ data: [2026, 2025] }),
  useEarlierSeasonPlayers: () => ({ data: state.earlier, isPending: false }),
}));
vi.mock("@/hooks/queries/useYearInReview", () => ({
  useSeasonAwardPicks: () => ({ data: state.picks, isPending: false }),
  useSaveSpiritAward: () => ({
    isPending: false,
    mutate: (v: unknown, opts?: { onSuccess?: () => void }) => {
      state.saved.push(v);
      opts?.onSuccess?.();
    },
  }),
}));

function inRouter(ui: React.ReactNode, path = "/players?tab=rankings") {
  const { hook, history } = memoryLocation({ path, record: true });
  return { ...render(<Router hook={hook}>{ui}</Router>), history };
}

describe("RankingsTab season view", () => {
  beforeEach(() => {
    state.standings = [st("a", "Asha", 120, 6, 2), st("me", "Me Myself", 40, 2), st("z", "Zero", 0, 0)];
  });

  it("hides the Season pill while the season race isn't deployed", () => {
    state.standings = null;
    inRouter(<RankingsTab />);
    expect(screen.queryByRole("button", { name: "Season" })).toBeNull();
  });

  it("opens the season table from the pill, highlights the player and links profiles", () => {
    const { history } = inRouter(<RankingsTab />);
    fireEvent.click(screen.getByRole("button", { name: "Season" }));
    expect(history.at(-1)).toBe("/players?tab=rankings&view=season");
    expect(screen.getByRole("table", { name: /Season race 2026/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Asha/ })).toHaveAttribute("href", "/player/a");
    // Zero-point rows are left out; the signed-in player's rank is called out.
    expect(screen.queryByText("Zero")).toBeNull();
    expect(screen.getByText(/You're/)).toHaveTextContent("You're #2 in 2026 with 40 points.");
    expect(screen.getByText(/5 points for each event entered/)).toBeInTheDocument();
  });

  it("switches year with replace", () => {
    const { history } = inRouter(<RankingsTab />, "/players?tab=rankings&view=season");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "2025" } });
    expect(history.at(-1)).toBe("/players?tab=rankings&view=season&season=2025");
  });
});

describe("SeasonAwardsBlock", () => {
  beforeEach(() => {
    state.standings = [st("a", "Asha", 120, 6, 2), st("b", "Bala", 90, 8), st("n", "Newbie", 60, 3)];
    state.earlier = ["a", "b"];
    state.picks = { "2026": { spirit: { player_id: "s1", name: "Sam", note: "Kept score all day" } } };
    state.isAdmin = false;
    state.saved = [];
  });

  it("shows the computed awards and the stored Spirit award", () => {
    inRouter(<SeasonAwardsBlock year={2026} climbers={[{ playerId: "n", from: 9, to: 3, up: 6 }]} />);
    expect(screen.getByText("Player of the Year").closest("li")).toHaveTextContent("Asha");
    expect(screen.getByText("Best Newcomer").closest("li")).toHaveTextContent("Newbie");
    expect(screen.getByText("Most Wins").closest("li")).toHaveTextContent("Bala");
    expect(screen.getByText("Most Improved").closest("li")).toHaveTextContent("#9 → #3");
    expect(screen.getByText("Spirit of the Club").closest("li")).toHaveTextContent("Kept score all day");
    expect(screen.queryByRole("button", { name: /Spirit award/ })).toBeNull();
  });

  it("lets an admin pick the Spirit award", () => {
    state.isAdmin = true;
    state.picks = {};
    inRouter(<SeasonAwardsBlock year={2026} climbers={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose the Spirit award" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "xen" } });
    fireEvent.click(screen.getByRole("button", { name: "Xena Spirit" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Why/ }), { target: { value: "  Organised every club night  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(state.saved).toEqual([{ year: 2026, pick: { player_id: "x1", name: "Xena Spirit", note: "Organised every club night" } }]);
  });

  it("renders nothing for visitors when there are no awards", () => {
    state.standings = null;
    state.picks = {};
    const { container } = inRouter(<SeasonAwardsBlock year={2026} climbers={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
