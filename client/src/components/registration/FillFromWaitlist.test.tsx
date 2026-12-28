import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WithdrawnSlot } from "@/services/tournament/withdrawnSlots";

const svc = vi.hoisted(() => ({
  fetchWithdrawnSlotOptions: vi.fn(),
  fillWithdrawnSlot: vi.fn(),
}));
const confirm = vi.hoisted(() => vi.fn((_o: { title: string; description?: string }) => Promise.resolve(true)));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/contexts/ConfirmContext", () => ({ useConfirm: () => ({ confirm }) }));
vi.mock("@/services/tournament/withdrawnSlots", async (orig) => ({
  ...(await orig<typeof import("@/services/tournament/withdrawnSlots")>()),
  ...svc,
}));

import { FillFromWaitlist, slotView } from "./FillFromWaitlist";

const slot = (over: Partial<WithdrawnSlot> = {}): WithdrawnSlot => ({
  request_id: "req1",
  category: "MS",
  participant_id: "p1",
  seed: 5,
  entry_name: "Ravi",
  blocked: null,
  waitlist: [
    { id: "w1", player_id: "a", partner_id: null, name: "Asha", has_partner: true, joined_at: "2026-12-01T10:00:00Z" },
    { id: "w2", player_id: "b", partner_id: null, name: "Bala", has_partner: true, joined_at: "2026-12-02T10:00:00Z" },
  ],
  ...over,
});

const renderIt = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FillFromWaitlist tournamentId="t1" requestId="req1" />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  confirm.mockImplementation(() => Promise.resolve(true));
});

describe("slotView", () => {
  it("hides before the draw and when the entry isn't in it", () => {
    expect(slotView(undefined)).toBe("hidden");
    expect(slotView(slot({ blocked: "no_draw" }))).toBe("hidden");
    expect(slotView(slot({ blocked: "entry_gone" }))).toBe("hidden");
    expect(slotView(slot({ blocked: "not_in_draw" }))).toBe("hidden");
  });

  it("says so when nobody is waiting or the first match has started", () => {
    expect(slotView(slot({ waitlist: [] }))).toBe("empty");
    expect(slotView(slot({ blocked: "first_match_started" }))).toBe("blocked");
    expect(slotView(slot())).toBe("pick");
  });
});

describe("FillFromWaitlist", () => {
  it("lists the waitlist oldest first and puts the picked entry into the draw", async () => {
    svc.fetchWithdrawnSlotOptions.mockResolvedValue({ available: true, slots: [slot()] });
    svc.fillWithdrawnSlot.mockResolvedValue({ status: "replaced", participant_id: "p1", name: "Bala", matches_updated: 1 });
    renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Fill from the waitlist \(2\)/ }));
    const items = screen.getAllByRole("listitem");
    expect(items[0].textContent).toContain("1. Asha");
    expect(items[1].textContent).toContain("2. Bala");
    fireEvent.click(screen.getAllByRole("button", { name: "Put into the draw" })[1]);
    await waitFor(() => expect(svc.fillWithdrawnSlot).toHaveBeenCalledWith("req1", "w2"));
    const asked = confirm.mock.calls[0][0];
    expect(asked.title).toBe("Put Bala into the draw?");
    expect(asked.description).toContain("takes Ravi's place in the Men's Singles draw (seed 5)");
    expect(asked.description).toContain("Ravi stays recorded as withdrawn");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Bala is in the Men's Singles draw"));
  });

  it("does nothing when the organiser cancels", async () => {
    confirm.mockImplementation(() => Promise.resolve(false));
    svc.fetchWithdrawnSlotOptions.mockResolvedValue({ available: true, slots: [slot()] });
    renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Fill from the waitlist/ }));
    fireEvent.click(screen.getAllByRole("button", { name: "Put into the draw" })[0]);
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(svc.fillWithdrawnSlot).not.toHaveBeenCalled();
  });

  it("shows the server's refusal", async () => {
    svc.fetchWithdrawnSlotOptions.mockResolvedValue({ available: true, slots: [slot()] });
    svc.fillWithdrawnSlot.mockResolvedValue({ status: "refused", reason: "first_match_started" });
    renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Fill from the waitlist/ }));
    fireEvent.click(screen.getAllByRole("button", { name: "Put into the draw" })[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Their first match has started or is decided, so the slot can't be filled."));
  });

  it("explains a started first match instead of offering the list", async () => {
    svc.fetchWithdrawnSlotOptions.mockResolvedValue({ available: true, slots: [slot({ blocked: "first_match_started" })] });
    renderIt();
    expect(await screen.findByText(/first match has started/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Fill from the waitlist/ })).toBeNull();
  });

  it("stays hidden until the migration is applied", async () => {
    svc.fetchWithdrawnSlotOptions.mockResolvedValue({ available: false, slots: [] });
    const { container } = renderIt();
    await waitFor(() => expect(svc.fetchWithdrawnSlotOptions).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
