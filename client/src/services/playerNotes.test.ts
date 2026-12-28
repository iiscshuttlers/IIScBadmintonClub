import { beforeEach, describe, expect, it, vi } from "vitest";

/** A chainable stand-in for supabase.from(...) that records what was asked. */
const db = vi.hoisted(() => {
  const state = {
    calls: [] as Array<{ method: string; args: unknown[] }>,
    result: { data: null as unknown, error: null as null | { message: string; code?: string } },
  };
  // A real promise of the canned result, with the query methods attached.
  const from = (table: string) => {
    state.calls.push({ method: "from", args: [table] });
    const builder = Object.assign(
      Promise.resolve().then(() => state.result),
      {} as Record<string, (...args: unknown[]) => unknown>,
    );
    for (const m of ["select", "eq", "in", "order", "delete", "upsert", "single"]) {
      builder[m] = (...args: unknown[]) => {
        state.calls.push({ method: m, args });
        return builder;
      };
    }
    return builder;
  };
  return { state, from };
});

vi.mock("@/lib/supabase", () => ({ supabase: { from: db.from } }));

import {
  NOTE_MAX_LENGTH,
  fetchMyNotes,
  isNotAppliedYet,
  normaliseNoteBody,
  noteProblem,
  privateNoteEditPath,
  saveMyNote,
} from "./playerNotes";

const ME = "me-id";
const RIVAL = "rival-id";

beforeEach(() => {
  db.state.calls = [];
  db.state.result = { data: null, error: null };
});

const methods = () => db.state.calls.map((c) => c.method);
const argsOf = (method: string) => db.state.calls.filter((c) => c.method === method).map((c) => c.args);

describe("note text", () => {
  it("trims and unifies line endings; blank means no note", () => {
    expect(normaliseNoteBody("  Smashes cross-court\r\nWeak lifts \n")).toBe("Smashes cross-court\nWeak lifts");
    expect(normaliseNoteBody(" \n ")).toBe("");
  });

  it("allows up to the limit", () => {
    expect(noteProblem("a".repeat(NOTE_MAX_LENGTH))).toBeNull();
    expect(noteProblem(`  ${"a".repeat(NOTE_MAX_LENGTH)}  `)).toBeNull();
    expect(noteProblem("a".repeat(NOTE_MAX_LENGTH + 1))).toMatch(/under 1000/);
  });

  it("links to the profile with the editor open", () => {
    expect(privateNoteEditPath(RIVAL)).toBe("/player/rival-id?note=edit");
  });
});

describe("isNotAppliedYet", () => {
  it("treats missing table/function/column codes as feature off", () => {
    for (const code of ["PGRST202", "PGRST205", "42P01", "42883", "42703"]) expect(isNotAppliedYet({ message: "x", code })).toBe(true);
    expect(isNotAppliedYet({ message: "x", code: "42501" })).toBe(false);
    expect(isNotAppliedYet(null)).toBe(false);
  });
});

describe("fetchMyNotes", () => {
  it("asks only for my notes on these players", async () => {
    db.state.result = { data: [{ player_id: RIVAL, body: "x", created_at: "", updated_at: "" }], error: null };
    const res = await fetchMyNotes(ME, [RIVAL, RIVAL, ME, ""]);
    expect(res).toEqual({ available: true, notes: [expect.objectContaining({ player_id: RIVAL })] });
    expect(argsOf("from")).toEqual([["private_player_notes"]]);
    expect(argsOf("eq")).toEqual([["author_id", ME]]);
    expect(argsOf("in")).toEqual([["player_id", [RIVAL]]]);
  });

  it("asks nothing when there is nobody to look up", async () => {
    expect(await fetchMyNotes(ME, [ME])).toEqual({ available: true, notes: [] });
    expect(db.state.calls).toEqual([]);
  });

  it("reports the feature as off before the migration", async () => {
    db.state.result = { data: null, error: { message: "Could not find the table", code: "PGRST205" } };
    expect(await fetchMyNotes(ME, [RIVAL])).toEqual({ available: false, notes: [] });
  });

  it("throws other errors", async () => {
    db.state.result = { data: null, error: { message: "network down" } };
    await expect(fetchMyNotes(ME, [RIVAL])).rejects.toThrow("network down");
  });
});

describe("saveMyNote", () => {
  it("upserts the trimmed note on (author, player)", async () => {
    db.state.result = { data: { player_id: RIVAL, body: "Lefty", created_at: "", updated_at: "" }, error: null };
    const saved = await saveMyNote(ME, RIVAL, "  Lefty \r\n");
    expect(saved).toMatchObject({ body: "Lefty" });
    expect(argsOf("upsert")).toEqual([[{ author_id: ME, player_id: RIVAL, body: "Lefty" }, { onConflict: "author_id,player_id" }]]);
    expect(methods()).not.toContain("delete");
  });

  it("deletes the note when it is emptied", async () => {
    expect(await saveMyNote(ME, RIVAL, "   ")).toBeNull();
    expect(methods()).toContain("delete");
    expect(argsOf("eq")).toEqual([
      ["author_id", ME],
      ["player_id", RIVAL],
    ]);
    expect(methods()).not.toContain("upsert");
  });

  it("refuses notes on yourself and over-long notes without asking the server", async () => {
    await expect(saveMyNote(ME, ME, "hi")).rejects.toThrow(/other players/);
    await expect(saveMyNote(ME, RIVAL, "a".repeat(NOTE_MAX_LENGTH + 1))).rejects.toThrow(/under/);
    expect(db.state.calls).toEqual([]);
  });
});
