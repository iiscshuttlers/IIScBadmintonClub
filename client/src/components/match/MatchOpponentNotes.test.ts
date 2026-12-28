import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { opponentIdsFor } from "./MatchOpponentNotes";
import type { MatchSide } from "@/lib/matchView";

function side(playerIds: string[], extra: Partial<MatchSide> = {}): MatchSide {
  return { label: playerIds.join(" / ") || "To be decided", isTbd: playerIds.length === 0, isBye: false, isWinner: false, seed: null, playerIds, ...extra };
}

describe("opponentIdsFor", () => {
  it("gives the other side's players when I play in the match", () => {
    const view = { sides: [side(["me", "partner"]), side(["a", "b"])] as [MatchSide, MatchSide] };
    expect(opponentIdsFor(view, "me")).toEqual(["a", "b"]);
    expect(opponentIdsFor(view, "partner")).toEqual(["a", "b"]);
    expect(opponentIdsFor(view, "b")).toEqual(["me", "partner"]);
  });

  it("gives nothing to viewers, signed-out visitors, byes and undecided opponents", () => {
    const view = { sides: [side(["me"]), side(["rival"])] as [MatchSide, MatchSide] };
    expect(opponentIdsFor(view, "someone-else")).toEqual([]);
    expect(opponentIdsFor(view, null)).toEqual([]);
    expect(opponentIdsFor({ sides: [side(["me"]), side([], { isBye: true })] }, "me")).toEqual([]);
    expect(opponentIdsFor({ sides: [side(["me"]), side([])] }, "me")).toEqual([]);
  });
});
