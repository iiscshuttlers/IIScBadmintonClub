import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import TournamentPrintPage from "./TournamentPrintPage";

const TID = "3f2b8c1e-1d2a-4b5c-8d9e-0a1b2c3d4e5f";
// 6:00 pm / 6:30 pm IST on 15 Dec, and the next morning.
const T6 = "2026-12-15T12:30:00.000Z";
const T630 = "2026-12-15T13:00:00.000Z";
const NEXT = "2026-12-16T03:30:00.000Z";

const m = (id: string, p: Record<string, unknown>) => ({
  id,
  category: "MS",
  match_code: `MS_R1_${id}`,
  round: 1,
  round_name: "Quarterfinal",
  match_number: 1,
  team1_label: `Left ${id}`,
  team2_label: `Right ${id}`,
  court_number: null,
  scheduled_at: null,
  status: "scheduled",
  ...p,
});

const MATCHES = [
  m("01", { court_number: "C1", scheduled_at: T630 }),
  m("02", { court_number: "Court 1", scheduled_at: T6 }),
  m("03", { court_number: "2", scheduled_at: T6 }),
  m("04", { court_number: "1", status: "completed", scheduled_at: T6 }),
  m("05", { court_number: "3", scheduled_at: NEXT }),
];

vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/queries/useTournamentRoute", () => ({
  useTournamentRoute: () => ({ kind: "ready", tournament: { id: TID, name: "Club Open", status: "active" }, lifecycle: "active" }),
}));
vi.mock("@/services/tournamentService", () => ({ fetchTournamentMatches: async () => MATCHES }));
const sponsors = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/hooks/queries/useTournamentSponsors", () => ({ useTournamentSponsors: () => sponsors.list }));

function renderAt(search: string) {
  const { hook } = memoryLocation({ path: `/tournaments/${TID}/print${search}` });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Router hook={hook}>
        <Route path="/tournaments/:id/print">
          <TournamentPrintPage />
        </Route>
      </Router>
    </QueryClientProvider>,
  );
}

describe("TournamentPrintPage", () => {
  it("prints one court's matches for a day, grouping C1 / Court 1 as one court", async () => {
    renderAt("?court=1&day=2026-12-15");
    const order = await screen.findByRole("region", { name: "Order of play" });
    expect(within(order).getByText(/Court 1/)).toBeInTheDocument();
    const rows = within(order).getAllByRole("row").slice(1);
    // Played match left out; 6:00 before 6:30.
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("Left 02"), expect.stringContaining("Left 01")]);
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText("Order of play · Court 1 · Tue, 15 Dec 2026")).toBeInTheDocument();
    expect(screen.getByText(/1 page of score sheets/)).toBeInTheDocument();
  });

  it("shows every court that day and prints with window.print", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    renderAt("?day=2026-12-15");
    expect(await screen.findAllByRole("article")).toHaveLength(3);
    expect(screen.queryByText("Left 05")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalled();
  });

  it("prints the sponsors under the order of play and on every sheet", async () => {
    sponsors.list = [
      { id: "s1", tournament_id: TID, name: "Acme", label: "Title sponsor", website_url: null, logo_path: null, logo_url: null, sort_order: 0 },
      { id: "s2", tournament_id: TID, name: "Shuttle Co", label: null, website_url: null, logo_path: null, logo_url: null, sort_order: 1 },
    ];
    try {
      renderAt("?day=2026-12-15");
      expect(await screen.findAllByRole("article")).toHaveLength(3);
      expect(within(screen.getByRole("region", { name: "Sponsors" })).getByText("Acme")).toBeInTheDocument();
      expect(screen.getAllByText("Supported by Acme and Shuttle Co")).toHaveLength(3);
    } finally {
      sponsors.list = [];
    }
  });
});
