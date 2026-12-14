import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import PrizeCeremonyPage from "./PrizeCeremonyPage";

const TID = "3f2b8c1e-1d2a-4b5c-8d9e-0a1b2c3d4e5f";

const m = (p: Record<string, unknown>) => ({
  category: "MS",
  match_code: null,
  round: 1,
  round_name: null,
  match_number: 1,
  status: "completed",
  winner_side: 1,
  team1_label: null,
  team2_label: null,
  advances_to_match: null,
  advances_to_match_loser: null,
  tie_id: null,
  ...p,
});

const MATCHES = [
  m({ match_code: "MS_SF_01", round_name: "Semifinal", advances_to_match: "MS_F_01", team1_label: "Asha", team2_label: "Dev" }),
  m({ match_code: "MS_SF_02", round_name: "Semifinal", match_number: 2, advances_to_match: "MS_F_01", team1_label: "Bina", team2_label: "Esha" }),
  m({ match_code: "MS_F_01", round: 2, round_name: "Final", team1_label: "Asha", team2_label: "Bina", winner_side: 2 }),
  m({ category: "WS", match_code: "WS_F_01", round_name: "Final", team1_label: "Gita", team2_label: "Hema" }),
];

vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/queries/useTournamentRoute", () => ({
  useTournamentRoute: () => ({ kind: "ready", tournament: { id: TID, name: "Club Open", status: "completed", start_date: "2026-12-15" }, lifecycle: "completed" }),
}));
vi.mock("@/services/tournamentService", () => ({ fetchTournamentMatches: async () => MATCHES }));
vi.mock("@/components/ceremony/PrintCertificatesButton", () => ({ PrintCertificatesButton: () => <button type="button">Print all certificates</button> }));

function renderPage() {
  const { hook } = memoryLocation({ path: `/tournaments/${TID}/ceremony` });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Router hook={hook}>
        <Route path="/tournaments/:id/ceremony">
          <PrizeCeremonyPage />
        </Route>
      </Router>
    </QueryClientProvider>,
  );
}

const key = (k: string) => fireEvent.keyDown(window, { key: k });

describe("PrizeCeremonyPage", () => {
  it("reveals bronze, silver, gold with Space and →, back with ←, then the next category", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Men's Singles" })).toBeInTheDocument();
    expect(screen.queryByText("Dev")).toBeNull();
    expect(screen.getByText("Tap or press Space for bronze")).toBeInTheDocument();

    key(" ");
    expect(screen.getByText("Dev")).toBeInTheDocument();
    expect(screen.getByText("Esha")).toBeInTheDocument();
    expect(screen.queryByText("Asha")).toBeNull();

    key("ArrowRight");
    expect(screen.getByText("Asha")).toBeInTheDocument(); // silver
    expect(screen.queryByText("Bina")).toBeNull();

    key("ArrowLeft");
    expect(screen.queryByText("Asha")).toBeNull();

    key("ArrowRight");
    key("ArrowRight");
    expect(screen.getByText("Bina")).toBeInTheDocument(); // gold

    // Tapping the stage moves on to the next category.
    fireEvent.click(screen.getByLabelText(/Ceremony stage/));
    expect(screen.getByRole("heading", { name: "Women's Singles" })).toBeInTheDocument();
    key(" ");
    key(" ");
    expect(screen.getByText("Gita")).toBeInTheDocument();
    key(" ");
    expect(screen.getByText("Congratulations to every medal winner")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print all certificates" })).toBeInTheDocument();
  });
});
