import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MatchView } from "@/lib/matchView";
import { NO_CHEERS, type MatchCheerCounts } from "@/lib/cheers";

const auth = vi.hoisted(() => ({ session: null as null | { user: { id: string } } }));
const svc = vi.hoisted(() => ({
  fetchMatchCheers: vi.fn(),
  sendCheer: vi.fn(),
  subscribeToCheers: vi.fn(() => () => undefined),
}));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/services/tournament/cheers", () => svc);

import { MatchCheersCard } from "@/components/match/MatchCheersCard";

const MATCH_ID = "11111111-1111-4111-8111-111111111111";

function view(p: Partial<MatchView> = {}): MatchView {
  return {
    id: MATCH_ID,
    tournamentId: "t1",
    discipline: "MS",
    categoryLabel: "Men's Singles",
    roundName: "Final",
    round: 3,
    matchNumber: 1,
    matchCode: "MS_F_1",
    rubberLabel: null,
    tieId: null,
    sides: [
      { label: "Asha", playerIds: ["a"], seed: null, isWinner: false, isTbd: false, isBye: false },
      { label: "Bala", playerIds: ["b"], seed: null, isWinner: false, isTbd: false, isBye: false },
    ],
    state: "live",
    statusLabel: "Live",
    games: [],
    scoreText: null,
    court: "1",
    scheduledAt: null,
    startedAt: null,
    endedAt: null,
    nextMatchCode: null,
    ...p,
  };
}

const counts = (s1c: number, s1f = 0, s2c = 0, s2f = 0): MatchCheerCounts => ({
  side1: { clap: s1c, fire: s1f },
  side2: { clap: s2c, fire: s2f },
});

function renderCard(v: MatchView, tournament: { id: string; cheers_enabled?: boolean | null } = { id: "t1" }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MatchCheersCard view={v} tournament={tournament} />
    </QueryClientProvider>,
  );
}

describe("MatchCheersCard", () => {
  beforeEach(() => {
    auth.session = null;
    svc.fetchMatchCheers.mockReset();
    svc.sendCheer.mockReset();
    svc.subscribeToCheers.mockClear();
  });

  it("shows counts and a sign-in link to signed-out viewers of a live match", async () => {
    svc.fetchMatchCheers.mockResolvedValue({ available: true, counts: counts(4, 1, 2, 0) });
    renderCard(view());
    expect(await screen.findByText("Cheer them on")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in to cheer" })).toHaveAttribute("href", "/join");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/Asha: 4 claps and 1 fire/)).toBeInTheDocument();
    // Live counts arrive through Realtime.
    await waitFor(() => expect(svc.subscribeToCheers).toHaveBeenCalledWith({ matchId: MATCH_ID }, expect.any(Function)));
  });

  it("lets members cheer, then rests the buttons", async () => {
    auth.session = { user: { id: "u1" } };
    svc.fetchMatchCheers.mockResolvedValue({ available: true, counts: NO_CHEERS });
    svc.sendCheer.mockResolvedValue({ accepted: true, reason: null, remaining: 29, retryInMs: 0, counts: counts(0, 0, 0, 1) });
    renderCard(view());
    const fire = await screen.findByRole("button", { name: /Fire for Bala/ });
    fireEvent.click(fire);
    await waitFor(() => expect(svc.sendCheer).toHaveBeenCalledWith(MATCH_ID, 2, "fire"));
    expect(screen.getByRole("button", { name: /Fire for Bala \(1 so far\)/ })).toBeDisabled();
  });

  it("is hidden when the organisers turned cheers off", () => {
    svc.fetchMatchCheers.mockResolvedValue({ available: true, counts: counts(3) });
    const { container } = renderCard(view(), { id: "t1", cheers_enabled: false });
    expect(container).toBeEmptyDOMElement();
    expect(svc.fetchMatchCheers).not.toHaveBeenCalled();
  });

  it("is hidden before the migration is applied", async () => {
    svc.fetchMatchCheers.mockResolvedValue({ available: false, counts: NO_CHEERS });
    const { container } = renderCard(view());
    await waitFor(() => expect(svc.fetchMatchCheers).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("keeps a quiet final line after the match, and nothing when nobody cheered", async () => {
    svc.fetchMatchCheers.mockResolvedValue({ available: true, counts: counts(5) });
    renderCard(view({ state: "completed" }));
    expect(await screen.findByTestId("match-cheers-final")).toHaveTextContent("Asha");
    expect(screen.queryByText("Cheer them on")).toBeNull();

    svc.fetchMatchCheers.mockResolvedValue({ available: true, counts: NO_CHEERS });
    const other = renderCard(view({ id: "22222222-2222-4222-8222-222222222222", state: "completed" }));
    await waitFor(() => expect(svc.fetchMatchCheers).toHaveBeenCalledTimes(2));
    expect(other.container).toBeEmptyDOMElement();
  });

  it("is hidden for byes", () => {
    svc.fetchMatchCheers.mockResolvedValue({ available: true, counts: counts(1) });
    const v = view();
    const { container } = renderCard({ ...v, sides: [v.sides[0], { ...v.sides[1], label: "BYE", isBye: true }] });
    expect(container).toBeEmptyDOMElement();
  });
});
