import { describe, expect, it } from "vitest";
import { matchReadiness } from "./slotLabel";

describe("matchReadiness", () => {
  it("is ready when both sides are entries", () => {
    expect(matchReadiness({ team1_label: "Amy & Bo", team2_label: "Cy & Di" })).toEqual({ ready: true, waitsFor: [] });
  });
  it("names the matches a repechage match waits on", () => {
    expect(matchReadiness({ team1_label: "Loser of XD_RD1_01", team2_label: "Loser of XD_RD1_08" }))
      .toEqual({ ready: false, waitsFor: ["R1 #1", "R1 #8"] });
  });
  it("handles one known side and TBD", () => {
    expect(matchReadiness({ team1_label: "Amy & Bo", team2_label: "Winner of MS_QF_02" }).waitsFor).toEqual(["QF #2"]);
    expect(matchReadiness({ team1_label: "TBD", team2_label: null }).waitsFor).toEqual(["an earlier result"]);
  });
});
