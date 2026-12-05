import { describe, expect, it } from "vitest";
import { byeWalkoverSide, matchReadiness } from "./slotLabel";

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

describe("byeWalkoverSide", () => {
  it("a real entry beats the Buffer Player by walkover", () => {
    expect(byeWalkoverSide({ status: "scheduled", team1_label: "Abhishek Sampath", team2_label: "Buffer Player", player1_id: "p1" })).toBe(1);
    expect(byeWalkoverSide({ status: "scheduled", team1_label: "BYE", team2_label: "Asha & Bina", player2_id: "p2" })).toBe(2);
  });
  it("waits while the other side is still to be decided", () => {
    expect(byeWalkoverSide({ status: "scheduled", team1_label: "Loser of MS_RD1_01", team2_label: "Buffer Player" })).toBeNull();
  });
  it("ignores finished matches, two byes, and a real player named like a bye", () => {
    expect(byeWalkoverSide({ status: "walkover", team1_label: "A", team2_label: "BYE" })).toBeNull();
    expect(byeWalkoverSide({ status: "scheduled", team1_label: "BYE", team2_label: "Buffer" })).toBeNull();
    expect(byeWalkoverSide({ status: "scheduled", team1_label: "A", team2_label: "Buffer", player2_id: "real" })).toBeNull();
  });
});
