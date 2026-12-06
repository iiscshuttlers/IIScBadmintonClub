import { describe, expect, it } from "vitest";
import { claimRole, exactMember, nameScore, normalizeName, planExactLinks, splitPairName, suggestMembers } from "./entryLinking";

const members = [
  { id: "m1", full_name: "Ravi Kumar" },
  { id: "m2", full_name: "Ravi Shankar Kumar" },
  { id: "m3", full_name: "Asha Rao" },
  { id: "m4", full_name: "Bina Das" },
  { id: "m5", full_name: "Kiran R" },
  { id: "m6", full_name: "Om Prakash" },
  { id: "m7", full_name: "Om Prakash" },
];

describe("entry linking", () => {
  it("normalises names and splits pairs", () => {
    expect(normalizeName("  Ásha  RAO (EE) ")).toBe("asha rao");
    expect(splitPairName("Asha Rao & Bina Das")).toEqual(["Asha Rao", "Bina Das"]);
    expect(splitPairName("Asha / Bina")).toEqual(["Asha", "Bina"]);
    expect(splitPairName("Ravi Kumar")).toEqual(["Ravi Kumar"]);
  });

  it("scores close names", () => {
    expect(nameScore("ravi kumar", "Ravi Kumar")).toBe(1);
    expect(nameScore("Ravi Kumar", "Ravi Shankar Kumar")).toBe(0.9);
    expect(nameScore("Kiran Rao", "Kiran R")).toBe(0.6);
    expect(nameScore("Ravi Kumar", "Asha Rao")).toBe(0);
    expect(suggestMembers("Ravi Kumar", members).map((s) => s.member.id)).toEqual(["m1", "m2"]);
  });

  it("links only exact, unambiguous names, never a member twice in one category", () => {
    expect(exactMember("Om Prakash", members)).toBeNull(); // two members share it
    const plans = planExactLinks(
      [
        { id: "e1", category: "MS", display_name: "Ravi Kumar", player_id: null, partner_id: null },
        { id: "e2", category: "MS", display_name: "ravi kumar", player_id: null, partner_id: null },
        { id: "e3", category: "MS", display_name: "Om Prakash", player_id: null, partner_id: null },
        { id: "e4", category: "XD", display_name: "Asha Rao & Bina Das", player_id: null, partner_id: null },
        { id: "e5", category: "XD", display_name: "Kiran R & Someone", player_id: "m5", partner_id: null },
      ],
      members,
      (c) => c === "XD",
    );
    expect(plans.map((p) => [p.entry.id, p.playerId, p.partnerId])).toEqual([
      ["e1", "m1", null],
      ["e4", "m3", "m4"],
    ]);
  });

  it("knows which side of an entry a player is claiming", () => {
    const e = { id: "e", category: "XD", display_name: "Asha Rao & Bina Das", player_id: null, partner_id: null };
    expect(claimRole(e, "Bina Das", true)).toBe("partner");
    expect(claimRole(e, "Asha Rao", true)).toBe("player");
    expect(claimRole(e, "Ravi Kumar", true)).toBeNull();
    expect(claimRole({ ...e, player_id: "x" }, "Asha Rao", true)).toBeNull();
  });
});
