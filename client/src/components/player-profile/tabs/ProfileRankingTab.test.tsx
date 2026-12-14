import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

const matches = vi.hoisted(() => ({ value: [] as unknown[] }));
const rankRows = vi.hoisted(() => ({ value: [] as unknown[] }));

vi.mock("@/hooks/usePlayerMatches", () => ({
  usePlayerMatches: () => ({ matches: matches.value, loading: false, error: null, refetch: () => {} }),
}));
vi.mock("@/hooks/queries/useTournamentRankChanges", () => ({
  useTournamentRankChanges: () => ({ data: rankRows.value }),
}));

import { ProfileRankingTab } from "@/components/player-profile/tabs/ProfileRankingTab";

const player = {
  id: "me",
  full_name: "Asha",
  elo_rating: 1400,
  singles_elo: 1380,
  doubles_elo: 1250,
  mixed_elo: null,
  win_loss_record: "14W - 1L",
  singles_record: "9W - 1L",
  doubles_record: "5-0",
  mixed_record: null,
} as any;

function renderTab() {
  return render(
    <ProfileRankingTab
      player={player}
      authSession={null}
      liveMatches={[]}
      HeadToHeadWidget={() => null}
      Badges={() => null}
      id="me"
      eloRank={{ overall: 1, singles: 1, doubles: 3, mixed: null }}
      eloHistoryData={[]}
    />,
  );
}

describe("ProfileRankingTab: career strip and rank history", () => {
  beforeEach(() => {
    matches.value = [];
    rankRows.value = [];
  });

  it("shows W–L and titles per list under each rank", () => {
    matches.value = [
      { round_name: "Final", category: "MS", winner_side: 1, player1_id: "me", player2_id: "x" },
      { round_name: "Final", category: "MS", winner_side: 1, player1_id: "me", player2_id: "y" },
    ];
    renderTab();
    expect(screen.getByText("W–L 14–1")).toBeTruthy();
    expect(screen.getByText("W–L 9–1")).toBeTruthy();
    expect(screen.getByText("W–L 5–0")).toBeTruthy();
    // Overall and Singles both show the two MS titles.
    expect(screen.getAllByText("2 titles")).toHaveLength(2);
  });

  it("shows the club rank after each tournament only when there is history", () => {
    const { unmount } = renderTab();
    expect(screen.queryByText("Club rank after each tournament")).toBeNull();
    unmount();

    rankRows.value = [
      { tournament_id: "t1", tournament_name: "Open 2027", start_date: "2027-02-10", end_date: "2027-02-12", player_id: "me", rank_before: 4, rank_after: 1 },
    ];
    renderTab();
    const section = screen.getByRole("region", { name: "Club rank after each tournament" });
    expect(within(section).getByText("Open 2027")).toBeTruthy();
    expect(within(section).getByText("#1")).toBeTruthy();
    expect(within(section).getByText("up 3")).toBeTruthy();
  });
});
