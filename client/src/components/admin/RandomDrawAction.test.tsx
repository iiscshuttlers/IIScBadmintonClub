import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Participant } from "@/types/tournament";

const svc = vi.hoisted(() => ({
  fetchDrawRecords: vi.fn(),
  runRandomDraw: vi.fn(),
}));
const confirm = vi.hoisted(() => vi.fn((_o: { title: string; description?: string }) => Promise.resolve(true)));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/contexts/ConfirmContext", () => ({ useConfirm: () => ({ confirm }) }));
vi.mock("@/services/tournament/drawRecords", async (orig) => ({
  ...(await orig<typeof import("@/services/tournament/drawRecords")>()),
  ...svc,
}));

import { RandomDrawAction, randomDrawHint } from "./RandomDrawAction";

const part = (id: string, seed: number | null): Participant => ({
  id, category: "MS", player_id: `p-${id}`, partner_id: null, display_name: id.toUpperCase(), seed, entry_round: null,
});
// 6 entries: seeds 1-2 published, 3-6 drawn. Listed out of order on purpose.
const parts = [part("f", 6), part("a", 1), part("d", 4), part("b", 2), part("c", 3), part("e", 5)];

const renderIt = (props: Partial<Parameters<typeof RandomDrawAction>[0]> = {}) => {
  const onSaved = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RandomDrawAction tournamentId="t1" category="MS" entries={parts} onSaved={onSaved} {...props} />
    </QueryClientProvider>,
  );
  return { onSaved };
};

beforeEach(() => {
  vi.clearAllMocks();
  confirm.mockImplementation(() => Promise.resolve(true));
  svc.fetchDrawRecords.mockResolvedValue({ available: true, records: [] });
});

describe("randomDrawHint", () => {
  it("explains what moves", () => {
    expect(randomDrawHint(2, 4, null, null)).toBe("The top 2 seeds stay where they are; the other 4 entries are drawn by lot and anyone can check it.");
    expect(randomDrawHint(0, 3, null, null)).toMatch(/^No published seeds here/);
    expect(randomDrawHint(2, 4, "seeds_missing", null)).toMatch(/Save Seeds/);
    expect(randomDrawHint(2, 4, null, "preview")).toMatch(/suggested seeds/);
  });
});

describe("RandomDrawAction", () => {
  it("draws the unseeded entries in seed order and reloads", async () => {
    svc.runRandomDraw.mockResolvedValue({ status: "saved", attempt: 1, drawNumber: 42, hasDraw: false });
    const { onSaved } = renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Draw unseeded players at random/ }));
    await waitFor(() => expect(svc.runRandomDraw).toHaveBeenCalledWith("t1", "MS", ["c", "d", "e", "f"]));
    expect(confirm.mock.calls[0][0].description).toContain("seed numbers (3–6)");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("MS drawn at random (attempt 1, draw number 42).");
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("tells the organiser to remake an existing bracket", async () => {
    svc.runRandomDraw.mockResolvedValue({ status: "saved", attempt: 2, drawNumber: 7, hasDraw: true });
    renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Draw unseeded players at random/ }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/Generate Bracket/)));
  });

  it("shows a refusal and doesn't reload", async () => {
    svc.runRandomDraw.mockResolvedValue({ status: "refused", reason: "draw_started" });
    const { onSaved } = renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Draw unseeded players at random/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/has been played/)));
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("is off while seeds are being previewed", async () => {
    renderIt({ blockedReason: "preview" });
    const button = await screen.findByRole("button", { name: /Draw unseeded players at random/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("counts earlier attempts and links to the check", async () => {
    svc.fetchDrawRecords.mockResolvedValue({ available: true, records: [{ category: "MS" }, { category: "MS" }, { category: "XD" }] });
    renderIt();
    expect(await screen.findByText("MS drawn 2 times · Check the draw")).toBeTruthy();
  });

  it("is hidden before the migration", async () => {
    svc.fetchDrawRecords.mockResolvedValue({ available: false, records: [] });
    renderIt();
    await waitFor(() => expect(svc.fetchDrawRecords).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /Draw unseeded/ })).toBeNull();
  });
});
