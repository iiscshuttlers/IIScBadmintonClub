import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string } },
  mode: "officials" as string,
}));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: unknown; className?: string }) => (
    <a href={href} className={className}>{children as never}</a>
  ),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ enabled }: { enabled?: boolean }) => ({ data: enabled === false ? undefined : state.mode }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ session: state.session }) }));
vi.mock("@/services/tournament/tournaments", () => ({ getTournamentContactsMode: vi.fn() }));
vi.mock("./TournamentQuestionsSection", () => ({ TournamentQuestionsSection: () => <div data-testid="qa" /> }));

import { TournamentInfoSection } from "./TournamentInfoSection";

beforeEach(() => {
  state.session = null;
  state.mode = "officials";
});

describe("TournamentInfoSection", () => {
  it("nothing filled: no info card (questions still get their turn)", () => {
    render(<TournamentInfoSection tournament={{ id: "t1", status: "upcoming", info: { rules: "  " } }} />);
    expect(screen.queryByTestId("tournament-info")).toBeNull();
    expect(screen.getByTestId("qa")).toBeInTheDocument();
  });

  it("shows filled fields only, in order, to signed-out viewers too", () => {
    render(
      <TournamentInfoSection
        tournament={{ id: "t1", status: "upcoming", info: { dress_code: "Non-marking shoes", reporting: "8:30 am at the desk" } }}
      />,
    );
    const terms = screen.getAllByRole("term").map((el) => el.textContent);
    expect(terms).toEqual(["Reporting time", "Dress code"]);
    expect(screen.getByText("Non-marking shoes")).toBeInTheDocument();
    expect(screen.queryByText(/Phone numbers/)).toBeNull();
  });

  it("points to the Schedule tab for numbers only when players can see them there", () => {
    state.session = { user: { id: "u1" } };
    const t = { id: "t1", status: "upcoming", info: { reporting: "9 am" } };
    const { rerender } = render(<TournamentInfoSection tournament={t} />);
    expect(screen.queryByText(/Phone numbers/)).toBeNull();

    state.mode = "everyone";
    rerender(<TournamentInfoSection tournament={{ ...t }} />);
    expect(screen.getByText(/Phone numbers for your opponents/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Schedule" })).toHaveAttribute("href", "/tournaments/t1/schedule");

    // Finished tournaments release no numbers.
    rerender(<TournamentInfoSection tournament={{ ...t, status: "completed" }} />);
    expect(screen.queryByText(/Phone numbers/)).toBeNull();
  });
});
