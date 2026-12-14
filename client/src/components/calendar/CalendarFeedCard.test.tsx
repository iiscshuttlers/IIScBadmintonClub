import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const svc = vi.hoisted(() => ({
  state: { available: true, token: null as string | null },
  request: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/contexts/ConfirmContext", () => ({ useConfirm: () => ({ confirm: () => Promise.resolve(true) }) }));
vi.mock("./calendarFeedService", () => ({
  CalendarFeedUnavailableError: class extends Error {},
  fetchMyCalendarToken: () => Promise.resolve(svc.state),
  requestCalendarToken: (reset: boolean) => svc.request(reset),
}));

import { CalendarFeedCard } from "./CalendarFeedCard";

const TOKEN = "ab".repeat(32);

function show(playerId: string | null = "me") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CalendarFeedCard playerId={playerId} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  svc.state = { available: true, token: null };
  svc.request.mockReset();
  // CI runs the unit tests without a .env, so pin the project URL here.
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("CalendarFeedCard", () => {
  it("stays hidden until the server side exists", async () => {
    svc.state = { available: false, token: null };
    const { container } = show();
    await new Promise((r) => setTimeout(r, 20));
    expect(container.innerHTML).toBe("");
  });

  it("makes the link on request, then offers Subscribe, Google Calendar and Copy", async () => {
    svc.request.mockResolvedValue(TOKEN);
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Get my calendar link/ }));
    const subscribe = await screen.findByRole("link", { name: /Subscribe/ });
    expect(svc.request).toHaveBeenCalledWith(false);
    expect(subscribe.getAttribute("href")).toMatch(new RegExp(`^webcal://.*/functions/v1/calendar-feed\\?t=${TOKEN}$`));
    expect(screen.getByRole("link", { name: /Google Calendar/ }).getAttribute("href")).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?cid=webcal/);
    expect(screen.getByRole("button", { name: /Copy link/ })).toBeTruthy();
  });

  it("makes a new link after confirming", async () => {
    svc.state = { available: true, token: TOKEN };
    svc.request.mockResolvedValue("cd".repeat(32));
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Make a new link/ }));
    await waitFor(() => expect(svc.request).toHaveBeenCalledWith(true));
    await waitFor(() => expect((screen.getByLabelText("Your calendar link") as HTMLInputElement).value).toContain("cd".repeat(32)));
  });
});
