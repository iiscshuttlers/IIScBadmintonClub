import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fairShuffle, FAIR_DRAW_ALGORITHM, type DrawRecord } from "@/lib/fairDraw";

const svc = vi.hoisted(() => ({
  fetchDrawRecords: vi.fn(),
  fetchDrawCheckContext: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/services/tournament/drawRecords", async (orig) => ({
  ...(await orig<typeof import("@/services/tournament/drawRecords")>()),
  ...svc,
}));

import { DrawCheckPanel } from "./DrawCheckPanel";

const ids = ["c", "d", "e", "f"];
const record = (over: Partial<DrawRecord> = {}): DrawRecord => ({
  id: "r1",
  tournament_id: "t1",
  category: "MS",
  attempt: 1,
  algorithm: FAIR_DRAW_ALGORITHM,
  draw_number: 42,
  entries: ids.map((id) => ({ id, name: `Player ${id.toUpperCase()}` })),
  positions: [3, 4, 5, 6],
  fixed_seeds: 2,
  result: fairShuffle(ids, 42),
  created_by_name: "Org",
  created_at: "2026-12-22T10:00:00Z",
  saved_at: "2026-12-22T10:00:01Z",
  ...over,
});

const renderIt = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DrawCheckPanel tournamentId="t1" />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  const saved = fairShuffle(ids, 99);
  svc.fetchDrawCheckContext.mockResolvedValue({
    drawnCategories: ["MS"],
    entries: saved.map((id, i) => ({ id, category: "MS", seed: 3 + i, display_name: id === "c" ? "Player Z" : `Player ${id.toUpperCase()}` })),
  });
});

describe("DrawCheckPanel", () => {
  it("shows nothing without random draws or before the migration", async () => {
    svc.fetchDrawRecords.mockResolvedValue({ available: false, records: [] });
    const { container } = renderIt();
    await waitFor(() => expect(svc.fetchDrawRecords).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("says how many times each category was drawn and re-runs an attempt", async () => {
    svc.fetchDrawRecords.mockResolvedValue({
      available: true,
      records: [record(), record({ id: "r2", attempt: 2, draw_number: 99, result: fairShuffle(ids, 99) }), record({ id: "x1", category: "XD" })],
    });
    renderIt();
    expect(await screen.findByText("MS drawn 2 times · XD drawn once")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Check the draw/ }));
    const ms = await screen.findByTestId("draw-check-MS");
    const attempts = within(ms).getAllByTestId("draw-attempt");
    expect(attempts).toHaveLength(2);
    // Only the latest saved attempt is compared with today's seeds.
    expect(within(attempts[1]).getByText("Today's seeds still follow this draw.")).toBeTruthy();
    fireEvent.click(within(attempts[1]).getByRole("button", { name: "Re-run" }));
    expect(within(attempts[1]).getByText("Re-run gives exactly the order that was saved.")).toBeTruthy();
    // A replaced entry shows its name then and now.
    expect(within(attempts[1]).getByText(/\(now Player Z\)/)).toBeTruthy();
    // XD has no bracket yet: no names.
    expect(within(screen.getByTestId("draw-check-XD")).getByText(/once this category's draw is published/)).toBeTruthy();
    expect(screen.getByText(/that step is not part of this check/)).toBeTruthy();
  });

  it("flags a saved order the number doesn't give", async () => {
    svc.fetchDrawRecords.mockResolvedValue({ available: true, records: [record({ result: ["f", "e", "d", "c"] })] });
    renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Check the draw/ }));
    const attempt = (await screen.findAllByTestId("draw-attempt"))[0];
    fireEvent.click(within(attempt).getByRole("button", { name: "Re-run" }));
    expect(within(attempt).getByText(/Re-run gives a different order/)).toBeTruthy();
  });

  it("marks attempts that were never saved", async () => {
    svc.fetchDrawRecords.mockResolvedValue({ available: true, records: [record({ result: null, saved_at: null })] });
    renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Check the draw/ }));
    const attempt = (await screen.findAllByTestId("draw-attempt"))[0];
    expect(within(attempt).getByText(/started, not saved/)).toBeTruthy();
    fireEvent.click(within(attempt).getByRole("button", { name: "Re-run" }));
    expect(within(attempt).getByText(/never saved/)).toBeTruthy();
  });
});
