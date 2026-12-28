import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TournamentQuestion, TournamentQuestionsState } from "@/lib/tournamentQuestions";

const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string } },
  data: undefined as TournamentQuestionsState | undefined,
  refresh: vi.fn(),
}));
const services = vi.hoisted(() => ({ askTournamentQuestion: vi.fn(), withdrawTournamentQuestion: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast }));
vi.mock("wouter", () => ({
  Link: ({ href, children, onClick, className }: { href: string; children: unknown; onClick?: () => void; className?: string }) => (
    <a href={href} onClick={onClick} className={className}>{children as never}</a>
  ),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ session: state.session }) }));
vi.mock("@/contexts/ConfirmContext", () => ({ useConfirm: () => ({ confirm: () => Promise.resolve(true) }) }));
vi.mock("@/hooks/queries/useTournamentQuestions", () => ({
  useTournamentQuestions: () => ({ data: state.data }),
  useRefreshTournamentQuestions: () => state.refresh,
}));
vi.mock("@/services/tournament/tournamentInfo", () => services);

import { TournamentQuestionsSection } from "./TournamentQuestionsSection";

const q = (over: Partial<TournamentQuestion>): TournamentQuestion => ({
  id: "q",
  question: "Is there parking?",
  answer: null,
  answered_at: null,
  pinned: false,
  hidden: false,
  created_at: "2026-12-20T10:00:00.000Z",
  mine: false,
  ...over,
});
const data = (over: Partial<TournamentQuestionsState>): TournamentQuestionsState => ({
  available: true,
  canManage: false,
  canAsk: false,
  openMine: 0,
  questions: [],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  state.session = null;
  state.data = undefined;
});

describe("TournamentQuestionsSection", () => {
  it("shows nothing until the feature is there", () => {
    state.data = { ...data({}), available: false };
    const { container } = render(<TournamentQuestionsSection tournamentId="t1" status="upcoming" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("signed out: hidden with nothing pinned; pinned Q&A plus a sign-in link otherwise", () => {
    state.data = data({});
    const { container, rerender } = render(<TournamentQuestionsSection tournamentId="t1" status="upcoming" />);
    expect(container).toBeEmptyDOMElement();

    state.data = data({ questions: [q({ id: "p", answer: "Yes, behind the hall.", pinned: true })] });
    rerender(<TournamentQuestionsSection tournamentId="t1" status="upcoming" />);
    expect(screen.getByText("Is there parking?")).toBeInTheDocument();
    expect(screen.getByText("Yes, behind the hall.")).toBeInTheDocument();
    expect(screen.getByText(/Sign in to ask the organisers/)).toBeInTheDocument();
  });

  it("a member asks a question", async () => {
    state.session = { user: { id: "u1" } };
    state.data = data({ canAsk: true });
    services.askTournamentQuestion.mockResolvedValue(undefined);
    render(<TournamentQuestionsSection tournamentId="t1" status="upcoming" />);
    fireEvent.click(screen.getByRole("button", { name: /Ask the organisers/ }));
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Can I play two doubles events?" } });
    fireEvent.click(screen.getByRole("button", { name: /Send/ }));
    await waitFor(() => expect(services.askTournamentQuestion).toHaveBeenCalledWith("t1", "Can I play two doubles events?"));
    expect(toast.success).toHaveBeenCalled();
    expect(state.refresh).toHaveBeenCalled();
  });

  it("shows the member's own questions and stops asking at 5 waiting", () => {
    state.session = { user: { id: "u1" } };
    state.data = data({
      canAsk: true,
      openMine: 5,
      questions: [q({ id: "m1", mine: true }), q({ id: "m2", mine: true, question: "Shuttle?", answer: "Mavis 350" })],
    });
    render(<TournamentQuestionsSection tournamentId="t1" status="upcoming" />);
    expect(screen.getByText("Your questions")).toBeInTheDocument();
    expect(screen.getByText("Mavis 350")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ask the organisers/ })).toBeNull();
    expect(screen.getByText(/You have 5 questions waiting/)).toBeInTheDocument();
  });

  it("managers are pointed to the organiser view", () => {
    state.session = { user: { id: "org" } };
    state.data = data({ canManage: true, canAsk: true, questions: [q({ id: "w1" }), q({ id: "w2" })] });
    render(<TournamentQuestionsSection tournamentId="t1" status="active" />);
    expect(screen.getByText(/2 questions waiting for an answer/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the organiser view" })).toHaveAttribute("href", "/tournaments/t1?panel=organizer");
  });
});
