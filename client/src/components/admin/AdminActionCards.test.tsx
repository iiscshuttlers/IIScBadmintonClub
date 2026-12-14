import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { AdminActionCard } from "@/lib/adminActions";

const state: { data?: AdminActionCard[]; isPending: boolean; isError: boolean; error?: unknown } = { data: [], isPending: false, isError: false };
const setLocation = vi.fn();
vi.mock("@/hooks/queries/useAdminActionItems", () => ({
  useAdminActionItems: () => ({ ...state, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("wouter", () => ({ useLocation: () => ["/admin", setLocation] }));

import { AdminActionCards } from "./AdminActionCards";

const card = (over: Partial<AdminActionCard>): AdminActionCard => ({
  id: "x",
  kind: "missing_officials",
  severity: "high",
  title: "Open: no umpire or referee assigned",
  detail: "d",
  count: 1,
  href: "/tournament-admin?id=t1&tab=officials",
  actionLabel: "Assign officials",
  ...over,
});

describe("AdminActionCards", () => {
  it("says so when nothing needs attention", () => {
    state.data = [];
    render(<AdminActionCards onOpenTab={vi.fn()} />);
    expect(screen.getByText("Nothing needs attention right now.")).toBeTruthy();
  });

  it("links tournament cards to the resolving screen and tab cards to the admin tab", () => {
    const onOpenTab = vi.fn();
    state.data = [card({}), card({ id: "guests", kind: "unresolved_identities", title: "1 guest identity to resolve", href: "#guests" })];
    render(<AdminActionCards onOpenTab={onOpenTab} />);
    fireEvent.click(screen.getByRole("button", { name: /no umpire or referee/ }));
    expect(setLocation).toHaveBeenCalledWith("/tournament-admin?id=t1&tab=officials");
    fireEvent.click(screen.getByRole("button", { name: /guest identity/ }));
    expect(onOpenTab).toHaveBeenCalledWith("guests");
  });

  it("never shows an empty list as 'all clear' when the check failed", () => {
    state.data = undefined;
    state.isError = true;
    render(<AdminActionCards onOpenTab={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toMatch(/status is unknown/);
    expect(screen.queryByText("Nothing needs attention right now.")).toBeNull();
    state.isError = false;
  });

  it("shows extra items (ended tournaments) and no all-clear when there are some", () => {
    state.data = [];
    render(<AdminActionCards onOpenTab={vi.fn()} extra={[{ key: "ended-t1", node: <p>Club Open ended</p> }]} />);
    expect(screen.getByText("Club Open ended")).toBeTruthy();
    expect(screen.queryByText("Nothing needs attention right now.")).toBeNull();
  });

  it("hands page links to onOpenHref when given (Home keeps them inside the console)", () => {
    const onOpenHref = vi.fn();
    setLocation.mockClear();
    state.data = [card({})];
    render(<AdminActionCards onOpenTab={vi.fn()} onOpenHref={onOpenHref} />);
    fireEvent.click(screen.getByRole("button", { name: /no umpire or referee/ }));
    expect(onOpenHref).toHaveBeenCalledWith("/tournament-admin?id=t1&tab=officials");
    expect(setLocation).not.toHaveBeenCalled();
  });

  it("distinguishes permission denial from an unknown fetch failure", () => {
    state.data = undefined;
    state.isError = true;
    state.error = { code: "42501" };
    render(<AdminActionCards onOpenTab={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toMatch(/don't have permission/);
    expect(screen.queryByText("Nothing needs attention right now.")).toBeNull();
    state.isError = false;
    state.error = undefined;
  });
});
