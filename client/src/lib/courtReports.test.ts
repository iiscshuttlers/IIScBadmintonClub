import { describe, expect, it } from "vitest";
import {
  COURT_CHOICES,
  MAX_OPEN_PER_MEMBER,
  canReportMore,
  closedLabel,
  courtLabel,
  descriptionProblem,
  myOpenCount,
  openOnCourt,
  parseCourtReports,
  photoExtension,
  photoObjectName,
  type CourtReport,
} from "./courtReports";

const base: CourtReport = {
  id: "r1",
  court: 1,
  description: "Torn net",
  photo_path: null,
  status: "open",
  mine: false,
  reporter_name: null,
  resolution_note: null,
  resolved_at: null,
  created_at: "2026-12-20T10:00:00Z",
};
const r = (over: Partial<CourtReport>): CourtReport => ({ ...base, ...over });

describe("court reports", () => {
  it("labels courts and the venue", () => {
    expect(courtLabel(2)).toBe("Court 2");
    expect(courtLabel(null)).toBe("Venue / other");
    expect(COURT_CHOICES.map((c) => c.label)).toEqual(["Court 1", "Court 2", "Court 3", "Venue / other"]);
    expect(COURT_CHOICES.at(-1)?.value).toBeNull();
  });

  it("needs 5 to 500 characters (trimmed)", () => {
    expect(descriptionProblem("  net ")).toMatch(/at least 5/);
    expect(descriptionProblem("Torn net")).toBeNull();
    expect(descriptionProblem("x".repeat(501))).toMatch(/under 500/);
  });

  it("limits each member to 3 open reports", () => {
    const mineOpen = [r({ id: "a", mine: true }), r({ id: "b", mine: true }), r({ id: "c", mine: true })];
    expect(MAX_OPEN_PER_MEMBER).toBe(3);
    expect(myOpenCount(mineOpen)).toBe(3);
    expect(canReportMore(mineOpen)).toBe(false);
    // Closed ones and other people's don't count.
    expect(canReportMore([...mineOpen.slice(0, 2), r({ id: "d", mine: true, status: "fixed" }), r({ id: "e" })])).toBe(true);
  });

  it("finds open reports on the same court (venue matches venue)", () => {
    const list = [r({ id: "a", court: 2 }), r({ id: "b", court: null }), r({ id: "c", court: 2, status: "fixed" })];
    expect(openOnCourt(list, 2).map((x) => x.id)).toEqual(["a"]);
    expect(openOnCourt(list, null).map((x) => x.id)).toEqual(["b"]);
    expect(openOnCourt(list, 3)).toEqual([]);
  });

  it("names photos inside the uploader's own folder with a safe file name", () => {
    const uid = "0A1B2C3D-0000-4000-8000-000000000001";
    const name = photoObjectName(uid, "webp", "ab-cd/ef..gh", 1700000000000);
    expect(name).toBe("0a1b2c3d-0000-4000-8000-000000000001/1700000000000-abcdefgh.webp");
    // Same shape the database accepts.
    expect(name).toMatch(/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/);
    expect(photoObjectName(uid, "jpg", "///")).toMatch(/-photo\.jpg$/);
  });

  it("accepts only the photo types the bucket takes", () => {
    expect(photoExtension("image/webp")).toBe("webp");
    expect(photoExtension("IMAGE/JPEG")).toBe("jpg");
    expect(photoExtension("image/png")).toBe("png");
    expect(photoExtension("image/heic")).toBeNull();
    expect(photoExtension("application/pdf")).toBeNull();
  });

  it("parses the server list defensively", () => {
    const out = parseCourtReports({
      is_admin: true,
      reports: [
        { id: "a", court: 3, description: "Light out", status: "fixed", mine: true, created_at: "2026-12-20T10:00:00Z", reporter_name: "Asha" },
        { id: "b", court: null, description: "Washroom tap", status: "weird", created_at: "2026-12-20T10:00:00Z" },
        { id: "c", description: "" },
        null,
      ],
    });
    expect(out.isAdmin).toBe(true);
    expect(out.reports.map((x) => [x.id, x.court, x.status, x.mine])).toEqual([
      ["a", 3, "fixed", true],
      ["b", null, "open", false],
    ]);
    expect(out.reports[0].reporter_name).toBe("Asha");
    expect(parseCourtReports(null)).toEqual({ isAdmin: false, reports: [] });
  });

  it("says how a closed report ended", () => {
    expect(closedLabel({ status: "fixed" })).toBe("Fixed");
    expect(closedLabel({ status: "not_a_problem" })).toMatch(/nothing to fix/);
  });
});
