import { describe, expect, it } from "vitest";
import type { RegistrationWindow } from "@/lib/registration/window";
import type { EntryRowData, PartnerRequest } from "@/types/registration";
import { buildPartnerBoard } from "./partnerBoardRules";

const open: RegistrationWindow = { state: "open", opensAt: null, closesAt: null, lockReason: null, canEdit: true };
const locked: RegistrationWindow = { state: "locked", opensAt: null, closesAt: null, lockReason: "manual", canEdit: false };

const row = (over: Partial<EntryRowData> & { id: string; category: string }): EntryRowData => ({
  tournament_id: "t1",
  player_id: null,
  partner_id: null,
  display_name: null,
  seed: null,
  created_at: "2026-12-01T00:00:00Z",
  looking_for_partner: false,
  ...over,
});

const looking = (id: string, category: string, playerId: string, name: string, gender: string | null = null) =>
  row({ id, category, player_id: playerId, looking_for_partner: true, player: { full_name: name, gender } });

const req = (over: Partial<PartnerRequest>): PartnerRequest => ({
  id: "q1", tournament_id: "t1", category: "MD", from_player_id: "me", to_player_id: "b", status: "pending",
  stale_reason: null, created_at: "", responded_at: null, ...over,
});

const base = {
  categories: ["MS", "MD", "XD"],
  windows: { MS: open, MD: open, XD: open } as Record<string, RegistrationWindow>,
  isVisible: () => true,
};

describe("buildPartnerBoard", () => {
  it("lists only doubles players entered alone and looking, A–Z, without the viewer", () => {
    const rows = [
      looking("r1", "MD", "c", "Chitra"),
      looking("r2", "MD", "b", "Bala"),
      row({ id: "r3", category: "MD", player_id: "d", looking_for_partner: false, player: { full_name: "Dev" } }),
      row({ id: "r4", category: "MD", player_id: "e", partner_id: "f", looking_for_partner: true, player: { full_name: "Esha" } }),
      looking("r5", "MS", "g", "Gita"),
      looking("r6", "MD", "me", "Me"),
      row({ id: "r7", category: "MD", player_id: "h", looking_for_partner: true, player: { full_name: "Guest", is_guest: true } }),
    ];
    const board = buildPartnerBoard({ ...base, rows, meId: "me" });
    // XD: nobody looking, but the viewer isn't entered there, so it stays for the hint.
    expect(board.map((s) => [s.category, s.players.length])).toEqual([["MD", 2], ["XD", 0]]);
    expect(board[0].players.map((p) => p.name)).toEqual(["Bala", "Chitra"]);
    expect(board[0].viewer).toBe("alone_looking");
    expect(board[0].players.every((p) => p.ask === "can_ask")).toBe(true);
  });

  it("respects the registration window and the visibility rule", () => {
    const rows = [looking("r1", "MD", "b", "Bala"), looking("r2", "XD", "c", "Chitra")];
    expect(buildPartnerBoard({ ...base, rows, meId: null, windows: { MD: locked, XD: open } }).map((s) => s.category)).toEqual(["XD"]);
    expect(buildPartnerBoard({ ...base, rows, meId: null, isVisible: (c) => c !== "XD" }).map((s) => s.category)).toEqual(["MD"]);
    expect(buildPartnerBoard({ ...base, rows, meId: null, windows: {} })).toEqual([]);
  });

  it("signed out: players shown without actions; empty categories dropped", () => {
    const board = buildPartnerBoard({ ...base, rows: [looking("r1", "MD", "b", "Bala")], meId: null });
    expect(board).toHaveLength(1);
    expect(board[0].viewer).toBe("signed_out");
    expect(board[0].players[0].ask).toBe("none");
  });

  it("tells a viewer who isn't entered (or is hidden) even when nobody is looking", () => {
    const board = buildPartnerBoard({
      ...base,
      rows: [row({ id: "r1", category: "XD", player_id: "me", looking_for_partner: false })],
      meId: "me",
    });
    expect(board.map((s) => [s.category, s.viewer])).toEqual([["MD", "not_entered"], ["XD", "alone_hidden"]]);
  });

  it("leaves out categories where the viewer already has a partner", () => {
    const rows = [looking("r1", "MD", "b", "Bala"), row({ id: "r2", category: "MD", player_id: "x", partner_id: "me" })];
    expect(buildPartnerBoard({ ...base, rows, meId: "me" }).map((s) => s.category)).not.toContain("MD");
  });

  it("marks waitlisted viewers", () => {
    const board = buildPartnerBoard({ ...base, rows: [looking("r1", "MD", "b", "Bala")], meId: "me", waitlistedCategories: ["MD"] });
    expect(board.find((s) => s.category === "MD")?.viewer).toBe("waitlisted");
  });

  it("shows requests already sent and received", () => {
    const rows = [looking("r1", "MD", "b", "Bala"), looking("r2", "MD", "c", "Chitra"), looking("r3", "MD", "d", "Dev")];
    const requests = [
      req({ to_player_id: "b" }),
      req({ id: "q2", from_player_id: "c", to_player_id: "me" }),
      req({ id: "q3", to_player_id: "d", status: "declined" }),
    ];
    const board = buildPartnerBoard({ ...base, rows, meId: "me", requests });
    expect(board[0].players.map((p) => [p.name, p.ask])).toEqual([["Bala", "asked"], ["Chitra", "asked_you"], ["Dev", "can_ask"]]);
  });

  it("follows the gender rules unless the tournament ignores them", () => {
    const rows = [looking("r1", "XD", "b", "Bala", "Male"), looking("r2", "XD", "c", "Chitra", "Female"), looking("r3", "MD", "d", "Dev", "Male")];
    const forHer = buildPartnerBoard({ ...base, rows, meId: "me", myGender: "Female" });
    // MD isn't hers to play; in XD she sees the men.
    expect(forHer.map((s) => s.category)).toEqual(["XD"]);
    expect(forHer[0].players.map((p) => p.name)).toEqual(["Bala"]);
    const ignored = buildPartnerBoard({ ...base, rows, meId: "me", myGender: "Female", ignoreGenderRules: true });
    expect(ignored.map((s) => s.category)).toEqual(["MD", "XD"]);
    expect(ignored.find((s) => s.category === "XD")!.players).toHaveLength(2);
  });
});
