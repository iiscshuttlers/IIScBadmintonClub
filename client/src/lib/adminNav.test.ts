import { describe, expect, it } from "vitest";
import {
  HASH_ALIASES, PANEL_META, SECTIONS, SECTION_OF, TABS, TAB_GROUPS, UMPIRE_PAGE,
  adminRedirect, canSeePanel, isMasterOnlySection, resolveTab, sectionOfPanel, visiblePanels,
} from "./adminNav";

const admin = { isAdmin: true, isMasterAdmin: false };
const master = { isAdmin: true, isMasterAdmin: true };
const umpire = { isAdmin: false, isMasterAdmin: false };

describe("admin navigation", () => {
  it("has 8 sections in 2 groups, and every panel sits in exactly one section", () => {
    expect(TAB_GROUPS.map((g) => g.title)).toEqual(["Club", "System"]);
    expect(SECTIONS.map((s) => s.id)).toEqual(["home", "tournament", "people", "content", "insights", "system", "history", "developer"]);
    const placed = SECTIONS.flatMap((s) => s.panels);
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed].sort()).toEqual(TABS.map((t) => t.id).sort());
    expect(SECTION_OF.get("inbox")).toBe("content");
  });

  it("Home is the landing panel", () => {
    expect(SECTIONS[0].panels).toEqual(["overview"]);
    expect(PANEL_META.get("overview")?.label).toBe("Home");
  });

  it("every old hash still opens a panel", () => {
    const old = [
      "overview", "analytics", "elo_audit", "inbox", "players", "role_manager", "guests", "tournament", "matches", "umpire",
      "content", "settings", "activity_log", "undo_history", "recycle_bin", "features", "features_catalog", "delivery",
      "changelog", "database_schema", "polls", "feedback", "moderation", "all_features", "architecture", "tooltips",
      "config", "noticeboard", "home_banners", "holidays", "videos", "convener_photos", "disputes", "feature_registry",
    ];
    for (const h of old) expect(resolveTab(`#${h}`), h).not.toBeNull();
    expect(resolveTab("#polls/edit")).toBe("content");
    expect(resolveTab("#home")).toBe("overview");
    expect(resolveTab("#health")).toBe("delivery");
    expect(resolveTab("#roles")).toBe("role_manager");
    expect(resolveTab("#nope")).toBeNull();
    expect(resolveTab("")).toBeNull();
  });

  it("aliases only point at panels that exist", () => {
    for (const [from, to] of Object.entries(HASH_ALIASES)) expect(PANEL_META.has(to), `${from} → ${to}`).toBe(true);
  });

  it("Activity Log and Undo History open the one History timeline", () => {
    expect(resolveTab("#activity_log")).toBe("timeline");
    expect(resolveTab("#undo_history")).toBe("timeline");
    expect(resolveTab("#history")).toBe("timeline");
    expect(sectionOfPanel("timeline")?.panels).toEqual(["timeline", "recycle_bin"]);
  });

  it("the Features catalog and the feature switches share one Feature flags panel", () => {
    for (const h of ["features_catalog", "all_features", "feature_registry", "flags"]) expect(resolveTab(`#${h}`)).toBe("feature_flags");
    expect(SECTION_OF.get("feature_flags")).toBe("system");
    // Live Ops keeps its own hash.
    expect(resolveTab("#features")).toBe("features");
  });

  it("Court reports sit in Content & inbox, App installs in System (still 8 sections)", () => {
    expect(SECTION_OF.get("court_reports")).toBe("content");
    expect(SECTION_OF.get("app_installs")).toBe("system");
    expect(sectionOfPanel("court_reports")?.panels).toEqual(["content", "inbox", "court_reports"]);
    expect(sectionOfPanel("app_installs")?.panels[0]).toBe("settings");
    expect(resolveTab("#court_reports")).toBe("court_reports");
    expect(resolveTab("#courts")).toBe("court_reports");
    expect(resolveTab("#installs")).toBe("app_installs");
    expect(resolveTab("#app_installs")).toBe("app_installs");
    // Plain admins see both.
    expect(canSeePanel(PANEL_META.get("court_reports"), admin)).toBe(true);
    expect(canSeePanel(PANEL_META.get("app_installs"), admin)).toBe(true);
    expect(SECTIONS).toHaveLength(8);
  });

  it("the embedded tournament manager keeps its sub-tab after the slash", () => {
    expect(resolveTab("#tournament/draw")).toBe("tournament");
    expect(resolveTab("#tournaments/schedule")).toBe("tournament");
  });

  it("master-only panels are hidden from plain admins; umpires see no admin panels", () => {
    expect(canSeePanel(PANEL_META.get("role_manager"), admin)).toBe(false);
    expect(canSeePanel(PANEL_META.get("role_manager"), master)).toBe(true);
    expect(visiblePanels(sectionOfPanel("players"), admin).map((t) => t.id)).toEqual(["players", "guests"]);
    expect(visiblePanels(sectionOfPanel("changelog"), admin).map((t) => t.id)).toEqual(["changelog"]);
    expect(SECTIONS.filter((s) => visiblePanels(s, umpire).length > 0)).toEqual([]);
    expect(SECTIONS.filter(isMasterOnlySection)).toEqual([]);
  });

  it("umpires get the redirect to the standalone umpire page", () => {
    expect(adminRedirect("", { ...umpire, isUmpire: true })).toBe(UMPIRE_PAGE);
    expect(adminRedirect("#players", { ...umpire, isUmpire: true })).toBe(UMPIRE_PAGE);
    // Admins stay in the console, except Umpire Mode, which is the umpire page.
    expect(adminRedirect("", { ...admin, isUmpire: true })).toBeNull();
    expect(adminRedirect("#overview", { ...admin, isUmpire: true })).toBeNull();
    expect(adminRedirect("#umpire", { ...admin, isUmpire: true })).toBe(UMPIRE_PAGE);
    // Signed-in members with no role are not redirected (they see "Admin Access Required").
    expect(adminRedirect("", { ...umpire, isUmpire: false })).toBeNull();
    expect(UMPIRE_PAGE).toBe("/umpire");
  });
});
