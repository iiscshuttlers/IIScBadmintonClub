import { describe, expect, it } from "vitest";
import { DRAW_SHEET_HEADER, drawSheetRows } from "./drawSheet";
import { generateRepechageBracket } from "./repechageBracket";

describe("drawSheetRows", () => {
  it("lists a repechage draw in play order with readable slots", () => {
    const rows = generateRepechageBracket(
      Array.from({ length: 19 }, (_, i) => ({ playerId: null, partnerId: null, displayName: `Pair ${i + 1}`, seed: i + 1 })),
      "XD",
      "t",
      true,
    );
    const sheet = drawSheetRows(rows as any, "XD");
    expect(sheet[0]).toEqual(DRAW_SHEET_HEADER);
    const stages = [...new Set(sheet.slice(1).map((r) => r[0]))];
    expect(stages.slice(0, 3)).toEqual(["Round 1", "Repechage", "Play-in"]);
    expect(sheet.flat().join(" ")).not.toMatch(/XD_(RD1|REP|PI|QF|SF|F)_\d+/);
    expect(sheet[sheet.length - 1][1]).toBe("3rd");
  });

  it("shows court, time and results", () => {
    const [, row] = drawSheetRows(
      [{ category: "MS", round: 1, round_name: "Round 1", match_number: 4, team1_label: "Asha", team2_label: "Bina",
         court_number: "2", scheduled_at: "2026-12-06T04:00:00Z", status: "completed", winner_side: 2, sets_history: ["28-30"] }],
      "MS",
    );
    expect(row[4]).toMatch(/^C2 · .*9:30/);
    expect(row[5]).toBe("Bina (28-30)");
    const [, wo] = drawSheetRows([{ category: "MS", round: 1, match_number: 1, team1_label: "Abhi", team2_label: "Buffer Player", status: "walkover", winner_side: 1 }], "MS");
    expect(wo[5]).toBe("W/O: Abhi");
  });
});
