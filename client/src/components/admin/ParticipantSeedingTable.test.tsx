import React, { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { Participant } from "@/types/tournament";

const fetchData = vi.fn();
vi.mock("@/services/tournament/seedSuggestionData", () => ({
  fetchSeedSuggestionData: (...a: unknown[]) => fetchData(...a),
}));
const confirm = vi.fn();
vi.mock("@/contexts/ConfirmContext", () => ({ useConfirm: () => ({ confirm }) }));

import { ParticipantSeedingTable } from "./ParticipantSeedingTable";

const entry = (i: number, seed: number, over: Partial<Participant> = {}): Participant => ({
  id: `e${i}`,
  tournament_id: "t-now",
  category: "MS",
  player_id: `p${i}`,
  partner_id: null,
  display_name: `Player ${i}`,
  seed,
  entry_round: null,
  created_at: `2026-12-01T10:0${i}:00Z`,
  ...over,
});

const noop = async () => {};

/** The seeding table with the Participants tab's preview state (seeds on screen until saved). */
function Harness({ initial, onPreview, onDiscard }: { initial: Participant[]; onPreview?: (s: Record<string, number>) => void; onDiscard?: () => void }) {
  const [parts, setParts] = useState(initial);
  const [before, setBefore] = useState<Participant[] | null>(null);
  return (
    <ParticipantSeedingTable
      category="MS"
      parts={parts}
      allPlayers={[]}
      isDoubles={false}
      selectedParts={[]}
      toggleSelect={() => {}}
      updateSeed={noop}
      updateEntryRound={noop}
      removeParticipant={noop}
      linkParticipantToPlayer={noop}
      linkParticipantToPartner={noop}
      saveEditedName={noop}
      seedPreviewActive={before !== null}
      onPreviewSeeds={(seeds) => {
        onPreview?.(seeds);
        setBefore((b) => b ?? parts);
        setParts((ps) => ps.map((p) => ({ ...p, seed: seeds[p.id] })).sort((a, b) => (a.seed ?? 0) - (b.seed ?? 0)));
      }}
      onDiscardSeedPreview={() => {
        onDiscard?.();
        if (before) setParts(before);
        setBefore(null);
      }}
    />
  );
}

const seedBoxes = () => (screen.getAllByRole("spinbutton") as HTMLInputElement[]).map((i) => i.value);

describe("ParticipantSeedingTable — Suggest seeds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchData.mockResolvedValue({
      ratings: { p3: { singles_elo: 1342, elo_rating: 1342 }, p4: { singles_elo: 1410, elo_rating: 1410 } },
      matches: [],
    });
  });

  it("fills sign-up-order seeds as a preview with a reason per entry, and discards it", async () => {
    const onPreview = vi.fn();
    const onDiscard = vi.fn();
    render(<Harness initial={[entry(1, 1), entry(2, 2), entry(3, 3), entry(4, 4)]} onPreview={onPreview} onDiscard={onDiscard} />);
    expect(screen.getByText("2 seeds for 4 entries.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Suggest seeds/ }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledTimes(1));
    expect(confirm).not.toHaveBeenCalled(); // sign-up order is not a choice to protect
    expect(fetchData.mock.calls[0][0]).toEqual(["p1", null, "p2", null, "p3", null, "p4", null]);
    expect(onPreview.mock.calls[0][0]).toEqual({ e4: 1, e3: 2, e1: 3, e2: 4 });

    expect(await screen.findByText(/Suggested 2 of 2 seeds from ratings and recent results. Not saved yet./)).toBeTruthy();
    expect(screen.getByText("Rating 1,410")).toBeTruthy();
    expect(screen.getByText("Suggested seed 1 ·", { exact: false })).toBeTruthy();
    expect(screen.getAllByText("No rating")).toHaveLength(2);
    expect(seedBoxes()).toEqual(["1", "2", "3", "4"]);
    expect(screen.getAllByText(/^Player \d$/).map((n) => n.textContent)).toEqual(["Player 4", "Player 3", "Player 1", "Player 2"]);

    fireEvent.click(screen.getByRole("button", { name: "Discard suggestion" }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText(/Not saved yet/)).toBeNull());
    expect(screen.queryByText("Rating 1,410")).toBeNull();
    expect(screen.getAllByText(/^Player \d$/).map((n) => n.textContent)).toEqual(["Player 1", "Player 2", "Player 3", "Player 4"]);
  });

  it("asks before replacing seeds set by hand, and changes nothing on Cancel", async () => {
    const onPreview = vi.fn();
    const handSet = [entry(2, 1), entry(1, 2), entry(3, 3), entry(4, 4)];
    confirm.mockResolvedValueOnce(false);
    render(<Harness initial={handSet} onPreview={onPreview} />);

    fireEvent.click(screen.getByRole("button", { name: /Suggest seeds/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toMatchObject({ title: "Replace the current seeds?" });
    expect(confirm.mock.calls[0][0].description).toMatch(/Nothing is saved until you press Save Seeds/);
    await waitFor(() => expect((screen.getByRole("button", { name: /Suggest seeds/ }) as HTMLButtonElement).disabled).toBe(false));
    expect(onPreview).not.toHaveBeenCalled();
    expect(screen.queryByText(/Not saved yet/)).toBeNull();

    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole("button", { name: /Suggest seeds/ }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Not saved yet/)).toBeTruthy();
  });

  it("offers no seeds below 4 entries", async () => {
    render(<Harness initial={[entry(1, 1), entry(2, 2), entry(3, 3)]} />);
    expect(screen.getByText("No seeds below 4 entries.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Suggest seeds/ }));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchData).not.toHaveBeenCalled();
  });
});
