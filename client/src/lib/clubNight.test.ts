import { describe, expect, it } from "vitest";
import {
  categoryState,
  categoryStateText,
  clubNightDrawRows,
  clubNightTournamentRow,
  defaultClubNightName,
  entriesByCategory,
  entryName,
  isNotAvailableYet,
  isSoloDoublesEntry,
  orderClubNightCategories,
  pairSolos,
  seededRng,
  shuffle,
  type ClubNightEntry,
} from "./clubNight";

const NOW = "2026-12-15T13:00:00.000Z"; // 6:30 pm IST, Tuesday

function entry(id: string, category: string, over: Partial<ClubNightEntry> = {}): ClubNightEntry {
  return {
    id,
    category,
    player_id: `p-${id}`,
    partner_id: null,
    display_name: `Player ${id}`,
    created_at: `2026-12-15T13:0${id.length}:00.000Z`,
    player: { full_name: `Player ${id}`, gender: null },
    partner: null,
    ...over,
  };
}

describe("club night tournament row", () => {
  it("names it after today in IST", () => {
    expect(defaultClubNightName(NOW)).toBe("Club Night · Tue, 15 Dec 2026");
    // 11 pm UTC on the 15th is already the 16th in India.
    expect(defaultClubNightName("2026-12-15T23:00:00.000Z")).toBe("Club Night · Wed, 16 Dec 2026");
  });

  it("makes an open event for today that takes entries in the app", () => {
    const row = clubNightTournamentRow(
      { name: "  ", venue: " Gymkhana ", categories: ["XD", "MS"], countsForElo: true },
      { userId: "u1", isAdmin: false, now: NOW },
    );
    expect(row).toMatchObject({
      name: "Club Night · Tue, 15 Dec 2026",
      venue: "Gymkhana",
      start_date: "2026-12-15",
      end_date: "2026-12-15",
      status: "upcoming",
      format_family: "OPEN_EVENT",
      require_app_registration: true,
      club_night: true,
      created_by: "u1",
      year: 2026,
      categories: ["MS", "XD"],
    });
    // Only admins can make it count for ratings.
    expect(row.counts_for_elo).toBe(false);
    expect(clubNightTournamentRow({ name: "X", venue: "V", categories: [], countsForElo: true }, { userId: "u", isAdmin: true, now: NOW }).counts_for_elo).toBe(true);
  });

  it("orders categories and falls back to MS", () => {
    expect(orderClubNightCategories(["WD", "MS", "U19"])).toEqual(["MS", "WD", "U19"]);
    expect(orderClubNightCategories([])).toEqual(["MS"]);
  });

  it("recognises a database without the migration", () => {
    expect(isNotAvailableYet({ code: "PGRST204", message: "Could not find the 'club_night' column of 'tournaments'" })).toBe(true);
    expect(isNotAvailableYet({ code: "42703", message: "column tournaments.club_night does not exist" })).toBe(true);
    expect(isNotAvailableYet({ code: "23514", message: "tournament_not_ready" })).toBe(false);
    expect(isNotAvailableYet(null)).toBe(false);
  });
});

describe("entries", () => {
  it("names a pair from the players, else the stored name", () => {
    expect(entryName(entry("1", "MD", { partner_id: "p-2", partner: { full_name: "Ravi" }, player: { full_name: "Asha" } }))).toBe("Asha & Ravi");
    expect(entryName(entry("1", "MD", { partner_id: "p-2", partner: null, display_name: "Asha & Guest" }))).toBe("Asha & Guest");
    expect(entryName(entry("1", "MS", { player: null, display_name: null }))).toBe("Entry");
  });

  it("spots doubles entries without a partner", () => {
    expect(isSoloDoublesEntry(entry("1", "MD"))).toBe(true);
    expect(isSoloDoublesEntry(entry("1", "MS"))).toBe(false);
    expect(isSoloDoublesEntry(entry("1", "XD", { partner_id: "p-9" }))).toBe(false);
    expect(isSoloDoublesEntry(entry("1", "WD", { display_name: "Asha & Guest" }))).toBe(false);
  });

  it("groups by category in joining order, keeping empty categories", () => {
    const rows = [entry("22", "MS"), entry("1", "MS"), entry("3", "WS")];
    const g = entriesByCategory(rows, ["MS", "WS", "XD"]);
    expect(g.MS.map((e) => e.id)).toEqual(["1", "22"]);
    expect(g.XD).toEqual([]);
  });
});

describe("pairing solo players", () => {
  it("pairs everyone at random and leaves the odd one out", () => {
    const solos = ["a", "b", "c", "d", "e"].map((id) => entry(id, "MD"));
    const r = pairSolos(solos, "MD", seededRng(7));
    expect(r.pairs).toHaveLength(2);
    expect(r.leftover).toHaveLength(1);
    const ids = [...r.pairs.flatMap((p) => [p.a.id, p.b.id]), ...r.leftover.map((e) => e.id)].sort();
    expect(ids).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("is repeatable with the same seed and different with another", () => {
    const solos = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => entry(id, "WD"));
    const key = (seed: number) => pairSolos(solos, "WD", seededRng(seed)).pairs.map((p) => p.a.id + p.b.id).join(",");
    expect(key(3)).toBe(key(3));
    expect(new Set([1, 2, 3, 4, 5].map(key)).size).toBeGreaterThan(1);
  });

  it("pairs a man with a woman in mixed doubles; unknown genders fill the gap", () => {
    const solos = [
      entry("m1", "XD", { player: { full_name: "M1", gender: "Male" } }),
      entry("m2", "XD", { player: { full_name: "M2", gender: "M" } }),
      entry("m3", "XD", { player: { full_name: "M3", gender: "male" } }),
      entry("f1", "XD", { player: { full_name: "F1", gender: "Female" } }),
      entry("u1", "XD", { player: { full_name: "U1", gender: null } }),
    ];
    const r = pairSolos(solos, "XD", seededRng(1));
    expect(r.pairs).toHaveLength(2);
    const mixed = r.pairs.find((p) => p.b.id === "f1");
    expect(mixed?.a.id.startsWith("m")).toBe(true);
    const withUnknown = r.pairs.find((p) => p.b.id === "u1");
    expect(withUnknown?.a.id.startsWith("m")).toBe(true);
    expect(r.leftover).toHaveLength(1);
    expect(r.leftover[0].id.startsWith("m")).toBe(true);
  });

  it("never pairs two men in mixed doubles", () => {
    const solos = ["1", "2", "3"].map((id) => entry(id, "XD", { player: { full_name: id, gender: "M" } }));
    const r = pairSolos(solos, "XD", seededRng(2));
    expect(r.pairs).toEqual([]);
    expect(r.leftover).toHaveLength(3);
  });
});

describe("category state", () => {
  it("says what stops a draw", () => {
    expect(categoryState([], false)).toEqual({ kind: "too_few", entries: 0 });
    expect(categoryState([entry("1", "MS")], false)).toEqual({ kind: "too_few", entries: 1 });
    expect(categoryState([entry("1", "MS"), entry("2", "MS")], false)).toEqual({ kind: "ready", entries: 2 });
    expect(categoryState([entry("1", "MD"), entry("2", "MD", { partner_id: "x" })], false)).toEqual({ kind: "needs_pairs", entries: 2, solos: 1 });
    expect(categoryState([entry("1", "MS")], true)).toEqual({ kind: "drawn", entries: 1 });
    expect(categoryStateText({ kind: "ready", entries: 3 }, true)).toBe("3 pairs: ready");
    expect(categoryStateText({ kind: "too_few", entries: 1 }, false)).toBe("1 player: needs one more");
  });
});

describe("random draw", () => {
  it("makes a knockout with every entry once and byes for the rest", () => {
    const rows = clubNightDrawRows(["1", "2", "3", "4", "5"].map((id) => entry(id, "MS")), "MS", "t1", seededRng(11));
    // 8-draw: 4 first-round slots (3 byes), 2 semis, 1 final.
    expect(rows.filter((r) => r.round === 1)).toHaveLength(4);
    expect(rows.find((r) => r.round_name === "Final")).toBeTruthy();
    const firstRound = rows.filter((r) => r.round === 1).flatMap((r) => [r.player1_id, r.player2_id]).filter(Boolean);
    expect(new Set(firstRound).size).toBe(5);
    expect(rows.filter((r) => r.round === 1 && (r.team1_label === "BYE" || r.team2_label === "BYE"))).toHaveLength(3);
    expect(rows.every((r) => r.tournament_id === "t1" && r.category === "MS")).toBe(true);
  });

  it("keeps doubles partners together", () => {
    const pairs = ["1", "2", "3"].map((id) =>
      entry(id, "MD", { partner_id: `q-${id}`, player: { full_name: `A${id}` }, partner: { full_name: `B${id}` } }),
    );
    const rows = clubNightDrawRows(pairs, "MD", "t1", seededRng(5));
    const sides = rows.flatMap((r) => [[r.player1_id, r.player3_id, r.team1_label], [r.player2_id, r.player4_id, r.team2_label]]);
    for (const [p, q, label] of sides) {
      if (p && String(p).startsWith("p-")) {
        const id = String(p).slice(2);
        expect(q).toBe(`q-${id}`);
        expect(label).toBe(`A${id} & B${id}`);
      }
    }
  });

  it("draws nothing below two entries", () => {
    expect(clubNightDrawRows([entry("1", "MS")], "MS", "t1")).toEqual([]);
  });

  it("shuffle keeps every item", () => {
    expect(shuffle([1, 2, 3, 4], seededRng(9)).sort()).toEqual([1, 2, 3, 4]);
  });
});
