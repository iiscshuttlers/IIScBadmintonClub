import { describe, expect, it } from "vitest";
import { displayName, displaySide } from "./displayName";

describe("displayName", () => {
  it.each([
    ["suresh kaistha", "Suresh Kaistha"],
    ["KOTA SRINIVASA RAO", "Kota Srinivasa Rao"],
    ["jefrin sharmitha Prabhu", "Jefrin Sharmitha Prabhu"],
    ["Aneesh varla", "Aneesh Varla"],
    ["Radhika Dutt", "Radhika Dutt"],
    ["Dayanand VK", "Dayanand VK"],
    ["Md. Tariq Iqbal", "Md. Tariq Iqbal"],
    ["anne-marie d'souza", "Anne-Marie D'Souza"],
    ["  Jalaj   (RBCCPS) ", "Jalaj (RBCCPS)"],
  ])("%s → %s", (input, expected) => {
    expect(displayName(input)).toBe(expected);
  });

  it("handles empty values", () => {
    expect(displayName(null)).toBe("");
    expect(displayName("")).toBe("");
  });
});

describe("displaySide", () => {
  it("tidies each partner and keeps the separator", () => {
    expect(displaySide("Vivek Kumar & KOTA SRINIVASA RAO")).toBe("Vivek Kumar & Kota Srinivasa Rao");
    expect(displaySide("arjun / kabir")).toBe("Arjun / Kabir");
    expect(displaySide("Winner of SF #1")).toBe("Winner of SF #1");
  });
});
