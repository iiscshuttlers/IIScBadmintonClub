import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import TournamentRecapPage from "./TournamentRecapPage";
import type { RecapMatchRow } from "@/lib/tournamentRecap";

const TID = "3f2b8c1e-1d2a-4b5c-8d9e-0a1b2c3d4e5f";
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const auth = vi.hoisted(() => ({ value: { profile: null as null | { id: string }, isInitializing: false } }));
const recapCalls = vi.hoisted(() => [] as Array<string | null>);
const certificate = vi.hoisted(() => ({ last: null as any }));

const row = (p: Partial<RecapMatchRow>): RecapMatchRow => ({
  id: "m",
  tournament_id: TID,
  category: "MS",
  match_code: "MS_SF_1",
  round: 2,
  round_name: "Semi-Final",
  match_number: 1,
  team1_label: "Me",
  team2_label: "Pat",
  player1_id: ME,
  player2_id: "p2",
  player3_id: null,
  player4_id: null,
  court_number: null,
  status: "completed",
  score: null,
  sets_history: ["21-15", "21-17"],
  scheduled_at: null,
  started_at: null,
  ended_at: null,
  winner_side: 1,
  advances_to_match: "MS_F_1",
  advances_to_match_loser: null,
  rubber_label: null,
  tie_id: null,
  video_url: null,
  ...p,
});

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth.value }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/queries/useTournamentRankChanges", () => ({ useTournamentRankChanges: () => ({ data: [] }) }));
vi.mock("@/hooks/queries/useTournamentSponsors", () => ({ useTournamentSponsors: () => [] }));
vi.mock("@/components/tournament/CertificateDialog", () => ({
  CertificateDialog: ({ input }: any) => {
    certificate.last = input;
    return null;
  },
}));
vi.mock("@/hooks/queries/useTournamentRecap", () => ({
  useTournamentRecap: (_id: string, playerId: string | null) => {
    recapCalls.push(playerId);
    if (!playerId) return { isPending: false, isError: false, data: undefined };
    return {
      isPending: false,
      isError: false,
      refetch: () => undefined,
      data: {
        tournament: { id: TID, name: "Open 2026", start_date: "2026-08-10", end_date: "2026-08-11", status: "completed", format_family: "KNOCKOUT" },
        player: { id: playerId, full_name: playerId === ME ? "asha rao" : "Bala", avatar_url: null },
        rows:
          playerId === ME
            ? [
                row({ id: "sf" }),
                row({
                  id: "f",
                  match_code: "MS_F_1",
                  round: 3,
                  round_name: "Final",
                  team2_label: "Quinn",
                  player2_id: "q",
                  advances_to_match: null,
                  video_url: "https://youtu.be/abcdefghijk",
                }),
              ]
            : [],
      },
    };
  },
}));

function renderAt(path: string) {
  const { hook } = memoryLocation({ path });
  return render(
    <Router hook={hook}>
      <Route path="/tournaments/:id/recap">
        <TournamentRecapPage />
      </Route>
    </Router>,
  );
}

describe("TournamentRecapPage", () => {
  beforeEach(() => {
    recapCalls.length = 0;
    certificate.last = null;
    auth.value = { profile: null, isInitializing: false };
  });

  it("shows the signed-in player's own recap with finish, points, video and certificate", () => {
    auth.value = { profile: { id: ME }, isInitializing: false };
    renderAt(`/tournaments/${TID}/recap`);
    expect(recapCalls.at(-1)).toBe(ME);
    expect(screen.getByText("Your recap")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Asha Rao");
    expect(screen.getAllByText("Winner").length).toBeGreaterThan(0);
    // 5 entry + 20 for two wins + 25 title
    expect(screen.getByText("+50")).toBeInTheDocument();
    expect(screen.getByText("vs Quinn")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Men's Singles · Final/ })).toHaveAttribute(
      "href",
      expect.stringContaining("youtube.com/watch?v=abcdefghijk"),
    );
    fireEvent.click(screen.getByRole("button", { name: /Certificate/ }));
    expect(certificate.last).toMatchObject({ recipient: "Me", placement: "winner", category: "MS", tournamentName: "Open 2026" });
  });

  it("opens a shared ?player= recap signed out", () => {
    renderAt(`/tournaments/${TID}/recap?player=${ME}`);
    expect(recapCalls.at(-1)).toBe(ME);
    expect(screen.getByText("Tournament recap")).toBeInTheDocument();
  });

  it("asks a signed-out visitor without ?player= to sign in", () => {
    renderAt(`/tournaments/${TID}/recap`);
    expect(screen.getByText("Sign in to see your recap")).toBeInTheDocument();
  });

  it("says so when the player didn't play", () => {
    auth.value = { profile: { id: OTHER }, isInitializing: false };
    renderAt(`/tournaments/${TID}/recap`);
    expect(screen.getByText("You didn't play in Open 2026")).toBeInTheDocument();
  });
});
