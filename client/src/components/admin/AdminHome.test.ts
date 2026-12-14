import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/queries/useAdminHome", () => ({ useRecentAdminActivity: vi.fn() }));
vi.mock("./endedTournaments", () => ({ useEndedLiveTournaments: vi.fn() }));
vi.mock("./EndedTournamentCard", () => ({ EndedTournamentCard: () => null }));
vi.mock("@/components/admin/AdminActionCards", () => ({ AdminActionCards: () => null }));

import { inConsoleHref } from "./AdminHome";

describe("inConsoleHref", () => {
  it("opens tournament-manager links in the console's embedded manager, keeping id and tab", () => {
    expect(inConsoleHref("/tournament-admin?id=t1&tab=officials")).toBe("/admin?id=t1&tab=officials#tournament");
    expect(inConsoleHref("/tournament-admin")).toBe("/admin#tournament");
  });

  it("leaves other links alone", () => {
    expect(inConsoleHref("#inbox")).toBe("#inbox");
    expect(inConsoleHref("/host-tournament/new")).toBe("/host-tournament/new");
  });
});
