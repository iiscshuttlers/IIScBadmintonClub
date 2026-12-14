import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import ClubNightPage from "./ClubNightPage";

const TID = "3f2b8c1e-1d2a-4b5c-8d9e-0a1b2c3d4e5f";
const ME = "11111111-1111-4111-8111-111111111111";

const entry = (id: string, category: string, name: string, partner?: string) => ({
  id,
  category,
  player_id: `p-${id}`,
  partner_id: partner ? `q-${id}` : null,
  display_name: partner ? `${name} & ${partner}` : name,
  created_at: `2026-12-15T13:0${id}:00.000Z`,
  player: { full_name: name, gender: "M" },
  partner: partner ? { full_name: partner, gender: "M" } : null,
});

const state = vi.hoisted(() => ({
  entries: [] as unknown[],
  drawn: [] as string[],
  status: "upcoming",
  draws: [] as unknown[][],
  pairs: [] as unknown[][],
}));

vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: ME } }, profile: { id: ME }, isAdmin: false }) }));
vi.mock("@/contexts/ConfirmContext", () => ({ useConfirm: () => ({ confirm: async () => true }) }));
vi.mock("@/hooks/useManagedTournaments", () => ({ useManagedTournaments: () => ({ canManage: () => false, isLoading: false }) }));
vi.mock("@/hooks/queries/useTournamentRoute", () => ({
  useTournamentRoute: () => ({
    kind: "ready",
    lifecycle: state.status,
    tournament: {
      id: TID,
      name: "Club Night · Tue, 15 Dec 2026",
      status: state.status,
      created_by: ME,
      categories: ["MS", "MD"],
      require_app_registration: true,
      format_family: "OPEN_EVENT",
      club_night: true,
    },
  }),
}));
vi.mock("@/components/clubnight/JoinQrCard", () => ({ JoinQrCard: () => <div>QR code</div> }));
vi.mock("@/components/clubnight/clubNightActions", () => ({
  fetchClubNightEntries: async () => state.entries,
  fetchDrawnCategories: async () => state.drawn,
  admitWaitlist: async () => 0,
  goLive: async () => undefined,
  goLiveMessage: (e: Error) => e.message,
  removeClubNightEntry: async () => ({ status: "removed" }),
  savePairs: async (_t: string, _c: string, pairs: unknown[]) => {
    state.pairs.push(pairs);
    return { saved: pairs.length, refused: [] };
  },
  makeClubNightDraw: async (_t: unknown, entries: unknown[], cats: string[]) => {
    state.draws.push([entries.length, cats]);
    return { drawn: [{ category: "MS", entries: 3 }], matches: 3, byes: 1, liveError: null, live: true };
  },
}));

function renderPage() {
  const { hook } = memoryLocation({ path: `/tournaments/${TID}/club-night` });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Router hook={hook}>
        <Route path="/tournaments/:id/club-night">
          <ClubNightPage />
        </Route>
      </Router>
    </QueryClientProvider>,
  );
}

describe("ClubNightPage", () => {
  beforeEach(() => {
    state.entries = [
      entry("1", "MS", "Asha"),
      entry("2", "MS", "Bala"),
      entry("3", "MS", "Chitra"),
      entry("4", "MD", "Dev"),
      entry("5", "MD", "Eshan"),
      entry("6", "MD", "Farid", "Gopal"),
    ];
    state.drawn = [];
    state.status = "upcoming";
    state.draws = [];
    state.pairs = [];
  });

  it("lists who joined, pairs the solo doubles players and makes the draw for the ready categories", async () => {
    renderPage();
    const ms = await screen.findByRole("region", { name: "MS entries" });
    expect(await within(ms).findByText("Chitra")).toBeInTheDocument();
    const md = screen.getByRole("region", { name: "MD entries" });
    expect(within(md).getAllByText("Alone")).toHaveLength(2);
    expect(within(md).getByText("Farid & Gopal")).toBeInTheDocument();

    // MD waits for its solo players; MS is ready.
    const drawButton = screen.getByRole("button", { name: "Make the draw (MS)" });

    fireEvent.click(within(md).getByRole("button", { name: /Pair the solo players/ }));
    expect(within(md).getByRole("region", { name: "Proposed pairs" }).textContent).toMatch(/(Dev & Eshan|Eshan & Dev)/);
    fireEvent.click(within(md).getByRole("button", { name: "Confirm 1 pair" }));
    await waitFor(() => expect(state.pairs).toHaveLength(1));

    fireEvent.click(drawButton);
    await waitFor(() => expect(state.draws).toEqual([[6, ["MS", "MD"]]]));
    expect(await screen.findByText("Draw made. The Club Night is live.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open Today/ })).toHaveAttribute("href", `/tournament-admin?id=${TID}&tab=today`);
  });

  it("waits when no category has two entries", async () => {
    state.entries = [entry("1", "MS", "Asha")];
    renderPage();
    expect(await screen.findByRole("button", { name: "Waiting for entries" })).toBeDisabled();
  });
});
