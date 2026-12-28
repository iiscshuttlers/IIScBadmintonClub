import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { rpc } }));

import { askTournamentQuestion, fetchTournamentQuestions, isFeatureOff, saveTournamentInfo } from "./tournamentInfo";
import { fetchEntryAlertState, setEntryAlert } from "./entryAlerts";

beforeEach(() => rpc.mockReset());

describe("feature off until the migration is applied", () => {
  it("treats missing functions, tables and columns as off", () => {
    for (const code of ["PGRST202", "PGRST205", "42883", "42P01", "42703"]) {
      expect(isFeatureOff({ message: "", code })).toBe(true);
    }
    expect(isFeatureOff({ message: "denied", code: "42501" })).toBe(false);
    expect(isFeatureOff(null)).toBe(false);
  });

  it("questions and entry alerts read as unavailable instead of failing", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "no function", code: "PGRST202" } });
    await expect(fetchTournamentQuestions("t1")).resolves.toMatchObject({ available: false, questions: [] });
    await expect(fetchEntryAlertState("t1")).resolves.toMatchObject({ available: false, subscribed: false });
  });

  it("other errors still surface", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom", code: "XX000" } });
    await expect(fetchTournamentQuestions("t1")).rejects.toThrow("boom");
  });
});

describe("writes", () => {
  it("saves cleaned info and returns what the server stored", async () => {
    rpc.mockResolvedValue({ data: { reporting: "9 am" }, error: null });
    await expect(saveTournamentInfo("t1", { reporting: " 9 am ", notes: "  " })).resolves.toEqual({ reporting: "9 am" });
    expect(rpc).toHaveBeenCalledWith("set_tournament_info", { p_tournament_id: "t1", p_info: { reporting: "9 am" } });
  });

  it("passes the server's refusal through as the message", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "You have 5 questions waiting for an answer.", code: "54000" } });
    await expect(askTournamentQuestion("t1", "Where?")).rejects.toThrow(/5 questions waiting/);
    expect(rpc).toHaveBeenCalledWith("ask_tournament_question", { p_tournament_id: "t1", p_question: "Where?" });
  });

  it("switches the entries alert and returns the new state", async () => {
    rpc.mockResolvedValue({ data: { subscribed: true, can_manage: false, waiting: null, alerted: null }, error: null });
    await expect(setEntryAlert("t1", true)).resolves.toMatchObject({ available: true, subscribed: true });
    expect(rpc).toHaveBeenCalledWith("set_entry_open_alert", { p_tournament_id: "t1", p_on: true });
  });
});
