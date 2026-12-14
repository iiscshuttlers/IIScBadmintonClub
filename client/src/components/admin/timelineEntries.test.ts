import { describe, expect, it } from "vitest";
import type { AdminLogEntry } from "@/services/adminService";
import {
  ALL_ENTRIES, adminLabel, changeAdminLabel, entityTypeLabel, filterTimeline, mergeTimeline, timelineFacets, type ChangeRow,
} from "./timelineEntries";

const log = (id: number, at: string, email = "raja@iisc.ac.in"): AdminLogEntry => ({
  id, admin_email: email, action: `action_${id}`, details: null, created_at: at,
});
const change = (id: string, at: string, over: Partial<ChangeRow> = {}): ChangeRow => ({
  id, admin_id: "u1", action_type: "update", entity_type: "players", entity_id: "p1",
  before_state: {}, after_state: {}, label: `change ${id}`, created_at: at, ...over,
});
const none = { logsHaveMore: false, changesHaveMore: false };

describe("admin timeline", () => {
  it("interleaves the activity log and undo history newest first", () => {
    const merged = mergeTimeline(
      [log(1, "2026-12-01T10:00:00Z"), log(2, "2026-12-03T10:00:00Z")],
      [change("a", "2026-12-02T10:00:00+00:00"), change("b", "2026-12-04T10:00:00+00:00")],
      none,
    );
    expect(merged.map((e) => e.key)).toEqual(["change-b", "log-2", "change-a", "log-1"]);
  });

  it("holds back rows older than a source's unloaded pages, so nothing is skipped", () => {
    const logs = [log(5, "2026-12-05T00:00:00Z"), log(4, "2026-12-04T00:00:00Z")];
    const changes = [change("x", "2026-12-06T00:00:00Z"), change("y", "2026-12-01T00:00:00Z")];
    // Logs have older pages: anything before 4 Dec might be missing a log row.
    const merged = mergeTimeline(logs, changes, { logsHaveMore: true, changesHaveMore: false });
    expect(merged.map((e) => e.key)).toEqual(["change-x", "log-5", "log-4"]);
    expect(mergeTimeline(logs, changes, none)).toHaveLength(4);
  });

  it("names admins by e-mail on both sources", () => {
    expect(adminLabel("raja@iisc.ac.in")).toBe("raja");
    expect(adminLabel(null)).toBeNull();
    expect(changeAdminLabel("u1", { u1: "bina@iisc.ac.in" })).toBe("bina");
    expect(changeAdminLabel("me", {}, { id: "me", email: "raja@iisc.ac.in" })).toBe("raja");
    expect(changeAdminLabel("u9", {})).toBe("Unknown admin");
    const merged = mergeTimeline([log(1, "2026-12-01T00:00:00Z", "bina@x.in")], [change("a", "2026-12-02T00:00:00Z")], {
      ...none, emails: { u1: "bina@x.in" },
    });
    expect(merged.map((e) => e.admin)).toEqual(["bina", "bina"]);
  });

  it("filters by undoable, admin and entity type", () => {
    const merged = mergeTimeline(
      [log(1, "2026-12-01T00:00:00Z", "raja@x.in")],
      [
        change("a", "2026-12-02T00:00:00Z", { entity_type: "tournaments" }),
        change("b", "2026-12-03T00:00:00Z", { entity_type: "site_data", admin_id: "u2" }),
      ],
      { ...none, emails: { u1: "raja@x.in", u2: "bina@x.in" } },
    );
    expect(filterTimeline(merged, ALL_ENTRIES)).toHaveLength(3);
    expect(filterTimeline(merged, { ...ALL_ENTRIES, undoableOnly: true }).map((e) => e.key)).toEqual(["change-b", "change-a"]);
    expect(filterTimeline(merged, { ...ALL_ENTRIES, admin: "raja" }).map((e) => e.key)).toEqual(["change-a", "log-1"]);
    expect(filterTimeline(merged, { ...ALL_ENTRIES, entityType: "site_data" }).map((e) => e.key)).toEqual(["change-b"]);
    expect(timelineFacets(merged)).toEqual({ admins: ["bina", "raja"], entityTypes: ["site_data", "tournaments"] });
  });

  it("labels entity types for people", () => {
    expect(entityTypeLabel("tournament_matches")).toBe("Tournament matches");
    expect(entityTypeLabel("")).toBe("Other");
  });
});
