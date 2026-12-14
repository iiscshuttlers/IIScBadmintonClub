import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "@/lib/supabase";
import {
  acceptVolunteerOffer,
  declineVolunteerOffer,
  fetchMyVolunteerOffer,
  fetchTournamentVolunteerOffers,
  offerToOfficiate,
  type VolunteerOffer,
} from "./volunteers";
import { fetchMyRotaSlots, fetchTournamentRota, isNotAvailable } from "./rota";

vi.mock("@/lib/supabase", () => ({
  supabase: { from: vi.fn(), rpc: vi.fn() },
}));

const from = vi.mocked(supabase.from);

/** A chainable query stub that resolves to `result` at the end of any chain. */
function chain(result: unknown) {
  const q: Record<string, ReturnType<typeof vi.fn> | unknown> = {};
  for (const m of ["select", "eq", "in", "gte", "not", "order", "limit", "insert", "update", "delete"]) q[m] = vi.fn(() => q);
  q.single = vi.fn(() => Promise.resolve(result));
  q.maybeSingle = vi.fn(() => Promise.resolve(result));
  q.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return q as Record<string, ReturnType<typeof vi.fn>>;
}

const offer: VolunteerOffer = {
  id: "o1",
  tournament_id: "t1",
  player_id: "p1",
  role: "REFEREE",
  availability: "Sat 2-5 pm",
  note: null,
  status: "pending",
  created_at: "2026-12-15T06:30:00Z",
  decided_at: null,
  decided_by: null,
};

describe("before the migration is applied", () => {
  beforeEach(() => vi.clearAllMocks());

  it("recognises missing tables and columns", () => {
    expect(isNotAvailable({ message: "x", code: "42P01" })).toBe(true);
    expect(isNotAvailable({ message: "x", code: "PGRST205" })).toBe(true);
    expect(isNotAvailable({ message: "x", code: "42703" })).toBe(true);
    expect(isNotAvailable({ message: "x", code: "PGRST204" })).toBe(true);
    expect(isNotAvailable({ message: "x", code: "42501" })).toBe(false);
    expect(isNotAvailable(null)).toBe(false);
  });

  it("reports the features as not available instead of failing", async () => {
    from.mockReturnValue(chain({ data: null, error: { message: "relation does not exist", code: "42P01" } }) as never);
    await expect(fetchMyVolunteerOffer("t1", "p1")).resolves.toEqual({ available: false, offer: null });
    await expect(fetchTournamentVolunteerOffers("t1")).resolves.toEqual({ available: false, offers: [] });
    from.mockReturnValue(chain({ data: null, error: { message: "column does not exist", code: "42703" } }) as never);
    await expect(fetchTournamentRota("t1")).resolves.toEqual({ available: false, slots: [] });
    await expect(fetchMyRotaSlots(["u1"], "2026-12-15T06:30:00Z")).resolves.toEqual({ available: false, slots: [] });
  });

  it("other errors still throw", async () => {
    from.mockReturnValue(chain({ data: null, error: { message: "boom", code: "XX000" } }) as never);
    await expect(fetchTournamentRota("t1")).rejects.toThrow("boom");
  });
});

describe("offers", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sends a pending offer for the member", async () => {
    const q = chain({ data: offer, error: null });
    from.mockReturnValue(q as never);
    await offerToOfficiate("t1", "p1", { role: "REFEREE", availability: "Sat 2-5 pm", note: null });
    expect(from).toHaveBeenCalledWith("tournament_official_volunteers");
    expect(q.insert).toHaveBeenCalledWith({
      tournament_id: "t1",
      player_id: "p1",
      status: "pending",
      role: "REFEREE",
      availability: "Sat 2-5 pm",
      note: null,
    });
  });

  it("explains a second offer", async () => {
    from.mockReturnValue(chain({ data: null, error: { message: "duplicate key", code: "23505" } }) as never);
    await expect(offerToOfficiate("t1", "p1", { role: "UMPIRE", availability: "x", note: null })).rejects.toThrow(
      "You've already offered to help with this tournament",
    );
  });

  it("accepting adds the official in the offered role, then marks it accepted", async () => {
    const officials = chain({ data: null, error: null });
    const offers = chain({ data: null, error: null });
    from.mockImplementation(((table: string) => (table === "tournament_officials" ? officials : offers)) as never);
    await acceptVolunteerOffer(offer, "mgr");
    expect(officials.insert).toHaveBeenCalledWith({ tournament_id: "t1", user_id: "p1", role: "REFEREE", assigned_by: "mgr" });
    expect(offers.update).toHaveBeenCalledWith(expect.objectContaining({ status: "accepted", decided_by: "mgr" }));
    expect(offers.eq).toHaveBeenCalledWith("id", "o1");
  });

  it("accepting someone who already holds the role still marks the offer", async () => {
    const officials = chain({ data: null, error: { message: "duplicate", code: "23505" } });
    const offers = chain({ data: null, error: null });
    from.mockImplementation(((table: string) => (table === "tournament_officials" ? officials : offers)) as never);
    await expect(acceptVolunteerOffer(offer, "mgr")).resolves.toBeUndefined();
    expect(offers.update).toHaveBeenCalled();
  });

  it("a refused official insert leaves the offer pending", async () => {
    const officials = chain({ data: null, error: { message: "permission denied", code: "42501" } });
    const offers = chain({ data: null, error: null });
    from.mockImplementation(((table: string) => (table === "tournament_officials" ? officials : offers)) as never);
    await expect(acceptVolunteerOffer(offer, "mgr")).rejects.toThrow("permission denied");
    expect(offers.update).not.toHaveBeenCalled();
  });

  it("declining only sets the status", async () => {
    const offers = chain({ data: null, error: null });
    from.mockReturnValue(offers as never);
    await declineVolunteerOffer(offer, "mgr");
    expect(from).toHaveBeenCalledTimes(1);
    expect(offers.update).toHaveBeenCalledWith(expect.objectContaining({ status: "declined" }));
  });
});

describe("my rota slots", () => {
  beforeEach(() => vi.clearAllMocks());

  it("adds the tournament names and skips the query without ids", async () => {
    await expect(fetchMyRotaSlots([], "now")).resolves.toEqual({ available: true, slots: [] });
    expect(from).not.toHaveBeenCalled();

    const slot = { id: "s1", tournament_id: "t1", user_id: "u1", court: "1", start_time: "a", end_time: "b", note: null };
    const rota = chain({ data: [slot], error: null });
    const tournaments = chain({ data: [{ id: "t1", name: "Staff Open" }], error: null });
    from.mockImplementation(((table: string) => (table === "tournaments" ? tournaments : rota)) as never);
    const res = await fetchMyRotaSlots(["u1", "p1"], "2026-12-15T06:30:00Z");
    expect(rota.in).toHaveBeenCalledWith("user_id", ["u1", "p1"]);
    expect(rota.gte).toHaveBeenCalledWith("end_time", "2026-12-15T06:30:00Z");
    expect(res).toEqual({ available: true, slots: [{ ...slot, tournament_name: "Staff Open" }] });
  });
});
