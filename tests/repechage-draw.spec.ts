import { expect, test, type Page, type Route } from "@playwright/test";
import { generateRepechageBracket } from "../client/src/lib/repechageBracket";

// IST date-only string for today (IST is UTC+5:30, no daylight saving).
const TODAY_IST = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10); // date-ok: test fixture

/**
 * Seeded + repechage draw on the public tournament page, against a fixture
 * API (no real database): the early stages show as lists, slots read
 * "Winner of Play-in #7", a repechage player can be followed through every
 * stage, and the Overview explains the format.
 */
const TOURNAMENT_ID = "00000000-0000-4000-8000-0000000000aa";

function fixtureMatches() {
  const rows = generateRepechageBracket(
    Array.from({ length: 19 }, (_, i) => ({ playerId: null, partnerId: null, displayName: `Pair ${i + 1} & Mate ${i + 1}`, seed: i + 1 })),
    "XD",
    TOURNAMENT_ID,
    true,
  );
  const matches = rows.map((r, i) => ({
    ...r,
    id: `00000000-0000-4001-8000-${String(i + 1).padStart(12, "0")}`,
    status: "scheduled",
    winner_side: null as 1 | 2 | null,
    score: null as string | null,
    sets_history: [] as string[],
    court_number: null,
    scheduled_at: null,
    started_at: null,
    ended_at: null,
    result_revision: 0,
  }));
  // Round 1 is finished (seed 17 beats seed 4); results move on as the server would.
  const byCode = new Map(matches.map((m) => [m.match_code, m]));
  rows.filter((r) => r.round === 1).forEach((r, i) => {
    const m = byCode.get(r.match_code)!;
    m.status = "completed";
    m.winner_side = i === 2 ? 2 : 1;
    m.sets_history = [i === 2 ? "28-30" : "30-21"];
    m.score = m.sets_history[0];
    const win = m.winner_side === 1 ? m.team1_label : m.team2_label;
    const lose = m.winner_side === 1 ? m.team2_label : m.team1_label;
    const put = (code: string | null, pos: 1 | 2 | null, label: string) => {
      const t = code ? byCode.get(code) : null;
      if (!t) return;
      if (pos === 1) t.team1_label = label;
      else t.team2_label = label;
    };
    put(r.advances_to_match, r.advances_to_position, win);
    put(r.advances_to_match_loser, r.advances_to_position_loser, lose);
  });
  return matches;
}

const matches = fixtureMatches();
const tournament = {
  id: TOURNAMENT_ID,
  slug: "staff-repechage-fixture",
  name: "Staff Repechage Fixture",
  description: "Fixture",
  status: "active",
  // Today (IST), so the draw stays "live" whatever day the suite runs: a fixed
  // date in the past makes the page open on Results instead of Overview.
  start_date: TODAY_IST,
  end_date: TODAY_IST,
  venue: "Gymkhana Courts",
  location: "Gymkhana Courts",
  categories: ["XD"],
  tournament_type: "open",
  format_family: "OPEN_EVENT",
  counts_for_elo: false,
  bracket_format: "single_elim",
  draw_formats: { XD: "repechage" },
  show_brackets: true,
  show_participants: true,
  created_at: "2026-12-01T00:00:00.000Z",
  created_by: null,
  archived_at: null,
  require_app_registration: false,
  unavailable_court_periods: [],
  tournament_matches: matches,
  tournament_participants: [{ count: 19 }],
};

async function fulfillJson(route: Route, body: unknown) {
  await route.fulfill({ status: 200, contentType: "application/json", headers: { "content-range": "0-199/200" }, body: JSON.stringify(body) });
}

async function installFixtureApi(page: Page) {
  await page.route("**/auth/v1/**", (route) => fulfillJson(route, { user: null }));
  await page.route("**/functions/v1/**", (route) => fulfillJson(route, {}));
  await page.route("**/storage/v1/**", (route) => fulfillJson(route, []));
  await page.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split("/").pop();
    const wantsObject = (request.headers().accept ?? "").includes("application/vnd.pgrst.object");
    if (table === "tournaments") return fulfillJson(route, wantsObject ? tournament : [tournament]);
    if (table === "tournament_matches") return fulfillJson(route, wantsObject ? matches[0] : matches);
    return fulfillJson(route, wantsObject ? null : []);
  });
}

test.describe("seeded + repechage draw", () => {
  test.beforeEach(async ({ page }) => {
    await installFixtureApi(page);
  });

  test("draw tab: early stages as lists, readable slots, a player's whole road", async ({ page }) => {
    await page.goto(`/tournaments/${TOURNAMENT_ID}/draw`, { waitUntil: "domcontentloaded" });

    await expect(page.getByRole("heading", { name: "Repechage", exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "Play-in", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Knockout", exact: true })).toBeVisible();
    await expect(page.getByText("Winner of Play-in #7").first()).toBeVisible();
    await expect(page.getByText(/XD_(PI|REP|RD1)_\d+/).filter({ hasText: /^Winner of|^Loser of/ })).toHaveCount(0);

    // Seed 4 lost Round 1 and is in Repechage #3: tapping the name shows R1 → Repechage → Play-in.
    await page.getByRole("button", { name: "Show Pair 4 & Mate 4's road through the draw" }).click();
    const roadmap = page.getByText("Player Roadmap").locator("xpath=ancestor::div[contains(@class,'fixed')][1]");
    await expect(roadmap.getByText("Round 1", { exact: true })).toBeVisible();
    await expect(roadmap.getByText("Repechage", { exact: true })).toBeVisible();
    await expect(roadmap.getByText("Play-in", { exact: true })).toBeVisible();
    await roadmap.getByRole("button", { name: "Close" }).click();

    // Search finds a player who is only in the repechage, not a loose match in the tree.
    await page.getByPlaceholder("Find player...").fill("Pair 14");
    await expect(page.getByText("Player Roadmap").locator("..").getByText("Pair 14 & Mate 14")).toBeVisible();
  });

  test("overview explains the format", async ({ page }) => {
    // Open Overview itself: the default tab depends on the day (Match Centre while live).
    await page.goto(`/tournaments/${TOURNAMENT_ID}/overview`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "How this draw works" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Mixed Doubles uses a seeded draw with a second chance/)).toBeVisible();
  });
});
