import { describe, expect, it } from "vitest";
import { buildTournamentRuns, type RunMatchRow } from "./useTournamentMatchHistory";

const ME = "me";
const row = (round: number, round_name: string, iWon: boolean, extra: Partial<RunMatchRow> = {}): RunMatchRow => ({
  tournament_id: "t1",
  category: "MS",
  round,
  round_name,
  winner_side: iWon ? 1 : 2,
  player1_id: ME,
  player2_id: "them",
  player3_id: null,
  player4_id: null,
  tournaments: { name: "Staff Open" },
  ...extra,
});

describe("buildTournamentRuns", () => {
  it("keeps a repechage player in after a Round 1 loss", () => {
    const [run] = buildTournamentRuns([row(1, "Round 1", false), row(2, "Repechage", true), row(3, "Round of 32", true)], ME);
    expect(run).toMatchObject({ wins: 2, losses: 1, eliminated: false, deepest_round_name: "Round of 32" });
  });

  it("marks the run out when the latest match was lost", () => {
    const [run] = buildTournamentRuns([row(1, "Round 1", false), row(2, "Repechage", false)], ME);
    expect(run).toMatchObject({ eliminated: true, deepest_round_name: "Repechage" });
  });

  it("tracks the deepest round in a plain knockout", () => {
    const [run] = buildTournamentRuns([row(1, "Quarterfinal", true), row(2, "Semifinal", true), row(3, "Final", false)], ME);
    expect(run).toMatchObject({ wins: 2, losses: 1, eliminated: true, deepest_round_name: "Final" });
  });

  it("orders by round even if rows arrive out of order", () => {
    const [run] = buildTournamentRuns([row(3, "Final", true), row(1, "Quarterfinal", true), row(2, "Semifinal", true)], ME);
    expect(run).toMatchObject({ eliminated: false, deepest_round_name: "Final" });
  });

  it("reads side 2 and partners correctly, and splits runs by category", () => {
    const runs = buildTournamentRuns([
      row(1, "Round 1", true, { player1_id: "x", player2_id: "y", player4_id: ME, winner_side: 2 }),
      row(1, "Round 1", false, { category: "MD" }),
    ], ME);
    expect(runs.find((r) => r.category === "MS")).toMatchObject({ wins: 1, eliminated: false });
    expect(runs.find((r) => r.category === "MD")).toMatchObject({ losses: 1, eliminated: true });
    expect(runs[0]).not.toHaveProperty("_round");
  });
});
