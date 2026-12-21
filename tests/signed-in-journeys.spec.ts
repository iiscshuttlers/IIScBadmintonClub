import { expect, test, type Page, type Route } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";

/**
 * Signed-in UI journeys against deterministic, intercepted Supabase responses.
 * A fake session is placed in storage; every REST/auth/functions/realtime call
 * is answered locally, so nothing reaches (or mutates) the hosted project and
 * no real account is needed. Covers WP7 admin cards, WP8 claim + head-to-head,
 * and the contact-privacy client rules (no `select=*` on players).
 */

const ADMIN = "00000000-0000-4000-8000-0000000000a1";
const MEMBER = "00000000-0000-4000-8000-0000000000b1";
const RIVAL = "00000000-0000-4000-8000-0000000000b2";
const GUEST = "00000000-0000-4000-8000-0000000000c1";
const TOURNAMENT = "00000000-0000-4000-8000-000000000101";

function supabaseHost(): string {
  for (const f of [".env.local", ".env"]) {
    if (!existsSync(f)) continue;
    const line = readFileSync(f, "utf8").split(/\r?\n/).find((l) => l.startsWith("VITE_SUPABASE_URL="));
    if (line) return new URL(line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")).hostname;
  }
  return "placeholder.supabase.co";
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
function fakeSession(userId: string, email: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: userId, email, role: "authenticated", aud: "authenticated", exp })}.sig`;
  return {
    access_token: token,
    refresh_token: "fixture-refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    user: { id: userId, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} },
  };
}

const player = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  full_name: name,
  nickname: null,
  avatar_url: null,
  gender: "female",
  role: "player",
  is_guest: false,
  is_approved: true,
  deleted_at: null,
  elo_rating: 1200,
  singles_elo: 1200,
  doubles_elo: 1200,
  mixed_elo: 1200,
  created_at: "2026-01-01T00:00:00Z",
  ...extra,
});

const PLAYERS = [
  player(ADMIN, "Club Admin", { role: "admin" }),
  player(MEMBER, "Asha Rao"),
  player(RIVAL, "Bina Iyer"),
  player(GUEST, "Asha (guest)", { is_guest: true }),
];

const H2H_MATCHES = [
  { id: "m1", tournament_id: TOURNAMENT, status: "completed", category: "WS", match_code: "WS_F_01", round_name: "Final",
    player1_id: MEMBER, player2_id: RIVAL, player3_id: null, player4_id: null, winner_side: 1, winner_id: MEMBER,
    score: "21-15, 21-18", sets_history: ["21-15", "21-18"], ended_at: "2026-10-01T10:00:00Z", scheduled_at: null,
    created_at: "2026-10-01T09:00:00Z", tournaments: { name: "Open 2026", status: "completed" } },
  { id: "m2", tournament_id: TOURNAMENT, status: "walkover", category: "WS", match_code: "WS_SF_01", round_name: "Semi-final",
    player1_id: RIVAL, player2_id: MEMBER, player3_id: null, player4_id: null, winner_side: 2, winner_id: MEMBER,
    score: null, sets_history: null, ended_at: "2026-09-01T10:00:00Z", scheduled_at: null,
    created_at: "2026-09-01T09:00:00Z", tournaments: { name: "Autumn 2026", status: "completed" } },
];

interface Seen { playerSelects: string[]; rpcs: Record<string, unknown>[]; rpcNames: string[] }

// Cross-origin responses must expose content-range or supabase-js cannot read counts.
const CORS = { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range" };

async function fulfill(route: Route, body: unknown, headers: Record<string, string> = {}) {
  await route.fulfill({ status: 200, contentType: "application/json", headers: { ...CORS, ...headers }, body: JSON.stringify(body) });
}
const count = (route: Route, n: number) =>
  route.fulfill({ status: 200, headers: { ...CORS, "content-range": `0-0/${n}` }, body: "" });

async function installApi(page: Page, me: string, overrides: Record<string, (url: URL) => unknown> = {}): Promise<Seen> {
  const seen: Seen = { playerSelects: [], rpcs: [], rpcNames: [] };
  // Surface app exceptions in the test output instead of a generic error card.
  page.on("pageerror", (e) => console.log(`[pageerror] ${e.message} | ${(e.stack ?? "").split("\n").slice(1, 4).join(" | ")}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // React logs boundary-caught errors as "%o" + Error object: read the object.
    void Promise.all(
      m.args().map((a) => a.evaluate((v: unknown) => (v instanceof Error ? `${v.message} @ ${(v.stack ?? "").split("\n")[1] ?? ""}` : String(v))).catch(() => "")),
    ).then((parts) => {
      const text = parts.join(" ").slice(0, 500);
      if (/Error|error/.test(text)) console.log(`[console.error] ${text}`);
    });
  });
  const host = supabaseHost();
  const meRow = PLAYERS.find((p) => p.id === me)!;
  const email = me === ADMIN ? "admin@fixture.test" : "member@fixture.test";

  await page.addInitScript(
    ([key, session]) => {
      localStorage.setItem(key as string, session as string);
      localStorage.setItem("onboarding_completed_v1", "1"); // skip the first-run tour
      // Keep boundary-caught errors readable from the test (see dumpAppErrors).
      const w = window as unknown as { __appErrors: string[] };
      w.__appErrors = [];
      const orig = console.error.bind(console);
      console.error = (...args: unknown[]) => {
        const err = args.find((x) => x instanceof Error) as Error | undefined;
        if (err) w.__appErrors.push(`${err.message} @ ${(err.stack ?? "").split("\n").slice(1, 3).join(" ")}`);
        orig(...args);
      };
    },
    [`sb-${host.split(".")[0]}-auth-token`, JSON.stringify(fakeSession(me, email))],
  );
  await page.routeWebSocket(/realtime/, (ws) => ws.close());
  await page.route("**/functions/v1/**", (r) => fulfill(r, {}));
  await page.route("**/storage/v1/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("**/auth/v1/**", (r) => fulfill(r, fakeSession(me, email).user));
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.split("/rest/v1/")[1] ?? "";
    const wantsObject = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const isHead = req.method() === "HEAD" || (req.headers()["prefer"] ?? "").includes("count=exact");

    if (path.startsWith("rpc/")) {
      const fn = path.slice(4);
      seen.rpcNames.push(fn);
      seen.rpcs.push({ fn, body: req.postDataJSON?.() ?? null });
      if (overrides[`rpc:${fn}`]) return fulfill(route, overrides[`rpc:${fn}`](url));
      if (fn === "get_my_player_private") return fulfill(route, [{ id: me, email, iisc_email: null, contact_number: null, sr_number: null }]);
      if (fn === "resolve_my_player_id") return fulfill(route, me);
      return fulfill(route, []);
    }

    const table = path.split("?")[0];
    if (overrides[table]) {
      const body = overrides[table](url);
      if (isHead && typeof body === "number") return count(route, body);
      // A numeric override represents count-only fixture data. If another
      // widget reads rows from the same table, return an honest empty list
      // instead of a number that violates the PostgREST row shape.
      if (typeof body === "number") return fulfill(route, wantsObject ? null : []);
      return fulfill(route, wantsObject && Array.isArray(body) ? body[0] ?? null : body);
    }
    if (table === "players") {
      seen.playerSelects.push(url.searchParams.get("select") ?? "");
      const idEq = url.searchParams.get("id")?.replace(/^eq\./, "");
      if (isHead) return count(route, 0);
      if (idEq) {
        const row = PLAYERS.find((p) => p.id === idEq) ?? null;
        return fulfill(route, wantsObject ? row : row ? [row] : []);
      }
      return fulfill(route, wantsObject ? meRow : PLAYERS);
    }
    if (isHead) return count(route, 0);
    return fulfill(route, wantsObject ? null : []);
  });
  return seen;
}

async function dumpAppErrors(page: Page) {
  const errs = await page.evaluate(() => (window as unknown as { __appErrors?: string[] }).__appErrors ?? []);
  for (const e of errs) console.log(`[app error] ${e}`);
}

function expectNoPrivatePlayerReads(seen: Seen) {
  for (const sel of seen.playerSelects) {
    expect(sel, `player select must not request private columns: ${sel}`).not.toMatch(/(^|,)\s*\*\s*(,|$)|\bemail\b|contact_number|sr_number/);
  }
}

test("member compares two players: reconciled totals, walkover kept separate", async ({ page }) => {
  const seen = await installApi(page, MEMBER, {
    tournament_matches: () => H2H_MATCHES,
  });
  await page.goto(`/h2h?a=${MEMBER}&b=${RIVAL}`);
  await expect(page.getByRole("heading", { name: "Head-to-head" })).toBeVisible();
  await expect(page.getByLabel("1 wins to 0")).toBeVisible();
  await expect(page.getByText(/walkovers 1–0 \(not counted\)/)).toBeVisible();
  await expect(page.getByText(/Walkover — Asha Rao advanced/)).toBeVisible();
  await page.getByRole("button", { name: "XD" }).click();
  await expect(page).toHaveURL(/cat=XD/);
  await expect(page.getByText(/No recorded meetings in XD/)).toBeVisible();
  expectNoPrivatePlayerReads(seen);
});

test("profile Stats tab loads its charts on demand", async ({ page }) => {
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await installApi(page, MEMBER);
  const chartRequests: string[] = [];
  page.on("request", (r) => {
    if (/ProfileStatsTab|recharts/i.test(r.url())) chartRequests.push(r.url());
  });
  await page.goto(`/player/${MEMBER}`);
  await expect(page.getByRole("heading", { name: "Career Record" })).toBeVisible().catch(async (e) => {
    await dumpAppErrors(page);
    throw e;
  });
  // Overview doesn't fetch the Stats tab's chart code.
  expect(chartRequests.filter((u) => /ProfileStatsTab/.test(u))).toEqual([]);
  await page.getByRole("button", { name: "STATS", exact: true }).click();
  await expect(page).toHaveURL(/#STATS$/);
  await expect(page.getByRole("img", { name: "Player strengths radar chart" })).toBeVisible();
  expect(chartRequests.some((u) => /ProfileStatsTab/.test(u))).toBe(true);
  expect(errs).toEqual([]);
});

test("member asks to claim a guest record; nothing is linked by the request", async ({ page }) => {
  const seen = await installApi(page, MEMBER, {
    player_claim_requests: () => [],
    "rpc:request_player_claim": () => ({ request_id: 1, status: "pending", created: true }),
  });
  await page.goto(`/player/${GUEST}`);
  await expect(page.getByText(/is a guest record/)).toBeVisible().catch(async (e) => {
    await dumpAppErrors(page);
    throw e;
  });
  await page.getByRole("button", { name: "This is me — request link" }).click();
  const send = page.getByRole("button", { name: "Send request" });
  await expect(send).toBeDisabled();
  await page.getByLabel("How can an administrator verify this is you?").fill("I played the 3 Oct friendly; Bina can confirm.");
  await send.click();
  await expect.poll(() => seen.rpcNames.includes("request_player_claim")).toBe(true);
  expect(seen.rpcNames).not.toContain("merge_player_identity");
  expect(seen.rpcNames).not.toContain("decide_player_claim");
  expectNoPrivatePlayerReads(seen);
});

test("admin dashboard lists actionable items that link to their fix", async ({ page }) => {
  // A window around "today" in any timezone keeps the tournament active.
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const seen = await installApi(page, ADMIN, {
    tournaments: () => [{ id: TOURNAMENT, name: "Club Open", status: "active", start_date: day(-2), end_date: day(2) }],
    tournament_officials: () => [],
    tournament_matches: () => [],
  });
  await page.goto("/admin#overview");
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
  const officials = page.getByRole("button", { name: /Club Open: no umpire or referee assigned/ });
  await expect(officials).toBeVisible();
  // Friendly-match disputes were removed with the friendly matches table.
  await expect(page.getByRole("button", { name: /disputed results/ })).toHaveCount(0);
  await officials.click();
  // The tournament manager now opens inside the admin console.
  await expect(page).toHaveURL(new RegExp(`/admin\\?id=${TOURNAMENT}&tab=officials#tournament`));
  expectNoPrivatePlayerReads(seen);
});

test("mobile home shows one actionable My tournament card", async ({ page }) => {
  const primaryMatch = "00000000-0000-4000-8000-000000000310";
  const otherMatch = "00000000-0000-4000-8000-000000000311";
  const partner = "00000000-0000-4000-8000-0000000000b3";

  await page.setViewportSize({ width: 375, height: 812 });
  const seen = await installApi(page, MEMBER, {
    tournaments: () => [{
      id: TOURNAMENT,
      name: "Spectrum Open",
      status: "active",
      start_date: "2026-11-14",
      end_date: "2026-11-16",
    }],
    tournament_matches: () => [
      {
        id: primaryMatch,
        tournament_id: TOURNAMENT,
        category: "XD",
        match_code: "XD_QF_01",
        round: "QF",
        round_name: "Quarter-final",
        match_number: 1,
        team1_label: "Asha Rao & Dev Kumar",
        team2_label: "Bina Iyer & Chitra Shah",
        player1_id: MEMBER,
        player2_id: RIVAL,
        player3_id: partner,
        player4_id: "00000000-0000-4000-8000-0000000000b4",
        court_number: "2",
        status: "scheduled",
        score: null,
        sets_history: null,
        scheduled_at: "2026-11-15T09:30:00Z",
        started_at: null,
        ended_at: null,
        winner_side: null,
        advances_to_match: null,
        rubber_label: null,
        tie_id: null,
        points_to_win: 21,
        tournaments: { name: "Spectrum Open" },
      },
      {
        id: otherMatch,
        tournament_id: TOURNAMENT,
        category: "WS",
        match_code: "WS_R1_01",
        round: "R1",
        round_name: "Round 1",
        match_number: 2,
        team1_label: "Asha Rao",
        team2_label: "Bina Iyer",
        player1_id: MEMBER,
        player2_id: RIVAL,
        player3_id: null,
        player4_id: null,
        court_number: null,
        status: "pending",
        score: null,
        sets_history: null,
        scheduled_at: null,
        started_at: null,
        ended_at: null,
        winner_side: null,
        advances_to_match: null,
        rubber_label: null,
        tie_id: null,
        points_to_win: 21,
        tournaments: { name: "Spectrum Open" },
      },
    ],
  });

  await page.goto("/");

  const card = page.getByRole("region", { name: "My tournament" });
  await expect(card.getByRole("heading", { name: "Your next match" })).toBeVisible();
  await expect(card.getByText("Spectrum Open").first()).toBeVisible();
  await expect(card.getByRole("link", { name: "Open match" })).toHaveAttribute(
    "href",
    `/tournaments/${TOURNAMENT}/matches/${primaryMatch}`,
  );
  await expect(card.getByRole("link", { name: /WS.*Round 1/i })).toHaveAttribute(
    "href",
    `/tournaments/${TOURNAMENT}/matches/${otherMatch}`,
  );
  await expect(card.getByText("Time not assigned")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your next match" })).toHaveCount(1);
  await expect(page.locator("body")).not.toContainText(/report(?:ing)? time/i);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expectNoPrivatePlayerReads(seen);
});

test("tournament match back preserves filters and scroll context", async ({ page }) => {
  const filteredRoute = `/tournaments/${TOURNAMENT}/schedule?cat=XD&court=2&date=2026-11-15&status=upcoming`;
  const matches = Array.from({ length: 12 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(410 + index).padStart(12, "0")}`,
    tournament_id: TOURNAMENT,
    category: "XD",
    match_code: `XD_R1_${String(index + 1).padStart(2, "0")}`,
    round: 1,
    round_name: "Round 1",
    match_number: index + 1,
    team1_label: `Asha Rao & Partner ${index + 1}`,
    team2_label: `Bina Iyer & Rival ${index + 1}`,
    player1_id: MEMBER,
    player2_id: RIVAL,
    player3_id: null,
    player4_id: null,
    court_number: "2",
    status: "scheduled",
    score: null,
    sets_history: null,
    scheduled_at: `2026-11-15T${String(8 + Math.floor(index / 2)).padStart(2, "0")}:${index % 2 ? "30" : "00"}:00Z`,
    started_at: null,
    ended_at: null,
    winner_side: null,
    advances_to_match: null,
    rubber_label: null,
    tie_id: null,
    points_to_win: 21,
  }));
  const seen = await installApi(page, MEMBER, {
    tournaments: () => [{
      id: TOURNAMENT,
      name: "Spectrum Open",
      status: "active",
      format_family: "INDIVIDUAL",
      categories: ["XD"],
      start_date: "2026-11-14",
      end_date: "2026-11-16",
      show_participants: true,
    }],
    tournament_matches: (url) => {
      const requestedId = url.searchParams.get("id")?.replace(/^eq\./, "");
      return requestedId ? matches.find((match) => match.id === requestedId) ?? null : matches;
    },
    tournament_participants: () => [],
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(filteredRoute);
  // Tap a match further down the list, as a user would after scrolling: tapping
  // one above the fold makes Playwright scroll back up first, so the position
  // at the tap is near the top and the saved offset was 0 (the old flake).
  const firstMatch = matches[9].id;
  const matchLink = page.locator(`a[href="/tournaments/${TOURNAMENT}/matches/${firstMatch}"]`).first();
  const day = page.locator("details").filter({ has: page.locator("summary", { hasText: "Sunday, 15 November" }) }).first();
  await expect(day).toBeAttached();
  // The day may start open (it's today's or the only day); only open it if closed.
  if (!(await day.evaluate((d) => (d as HTMLDetailsElement).open))) await day.locator("summary").click();
  await expect(matchLink).toBeVisible();

  await matchLink.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

  // The upcoming-match cards pulse, so they never count as "stable"; tap anyway.
  await matchLink.click({ force: true });
  await expect(page).toHaveURL(new RegExp(`/tournaments/${TOURNAMENT}/matches/${firstMatch}$`));
  const savedListScroll = await page.evaluate((route) =>
    Number(sessionStorage.getItem(`iiscshuttlers:scroll:${route}`)), filteredRoute);
  expect(savedListScroll).toBeGreaterThan(100);
  const tournamentBack = page.getByRole("link", { name: "Spectrum Open" }).first();
  await expect(tournamentBack).toHaveAttribute("href", filteredRoute).catch(async (error) => {
    await dumpAppErrors(page);
    throw error;
  });

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${filteredRoute.replace(/[?]/g, "\\?")}$`));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(Math.max(0, savedListScroll - 5));

  if (!(await day.evaluate((d) => (d as HTMLDetailsElement).open))) await day.locator("summary").click();
  await matchLink.click({ force: true });
  await tournamentBack.click();
  await expect(page).toHaveURL(new RegExp(`${filteredRoute.replace(/[?]/g, "\\?")}$`));
  expectNoPrivatePlayerReads(seen);
});

test("match Back control returns to the previous screen, or up when opened directly", async ({ page }) => {
  const filteredRoute = `/tournaments/${TOURNAMENT}/schedule?cat=XD&court=2&date=2026-11-15&status=upcoming`;
  const match = {
    id: "00000000-0000-4000-8000-000000000501",
    tournament_id: TOURNAMENT,
    category: "XD",
    match_code: "XD_R1_01",
    round: 1,
    round_name: "Round 1",
    match_number: 1,
    team1_label: "Asha Rao & Partner",
    team2_label: "Bina Iyer & Rival",
    player1_id: MEMBER,
    player2_id: RIVAL,
    player3_id: null,
    player4_id: null,
    court_number: "2",
    status: "scheduled",
    score: null,
    sets_history: null,
    scheduled_at: "2026-11-15T08:00:00Z",
    started_at: null,
    ended_at: null,
    winner_side: null,
    advances_to_match: null,
    rubber_label: null,
    tie_id: null,
    points_to_win: 21,
  };
  await installApi(page, MEMBER, {
    tournaments: () => [{
      id: TOURNAMENT,
      name: "Spectrum Open",
      status: "active",
      format_family: "INDIVIDUAL",
      categories: ["XD"],
      start_date: "2026-11-14",
      end_date: "2026-11-16",
      show_participants: true,
    }],
    tournament_matches: (url) => (url.searchParams.get("id") ? match : [match]),
    tournament_participants: () => [],
  });
  const matchRoute = `/tournaments/${TOURNAMENT}/matches/${match.id}`;
  const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
  const backControl = breadcrumb.getByRole("link", { name: "Back" });
  const atFilteredRoute = new RegExp(`${filteredRoute.replace(/[?]/g, "\\?")}$`);

  // From the filtered schedule into a match and Back again: history, not a push.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(filteredRoute);
  await page.locator("summary").filter({ hasText: "Sunday, 15 November" }).click();
  await page.locator(`a[href="${matchRoute}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`${matchRoute}$`));
  const lengthOnMatch = await page.evaluate(() => history.length);
  await backControl.click();
  await expect(page).toHaveURL(atFilteredRoute);
  expect(await page.evaluate(() => history.length)).toBe(lengthOnMatch);
  await expect(breadcrumb.getByRole("link", { name: "All tournaments" })).toBeVisible();

  // Opened straight on the match (a shared link): Back goes up to the last
  // tournament view, replacing the entry instead of leaving the site.
  await page.goto(matchRoute);
  await expect(backControl).toHaveAttribute("href", filteredRoute);
  const lengthOnDirect = await page.evaluate(() => history.length);
  await backControl.click();
  await expect(page).toHaveURL(atFilteredRoute);
  expect(await page.evaluate(() => history.length)).toBe(lengthOnDirect);
});

// ── Gallery photo alerts (migration 20261121150000_gallery_album_alerts) ──

const GALLERY_PHOTOS = [
  { id: "g1", title: "Final", category: "Tournaments", subfolder: "Open Tournament August 2026",
    path: "gallery/Tournaments/Open Tournament August 2026/1.jpg", url: "https://res.cloudinary.com/demo/image/upload/v1/1.jpg" },
  { id: "g2", title: "Team", category: "Tournaments", subfolder: "BPL-2024",
    path: "gallery/Tournaments/BPL-2024/2.jpg", url: "https://res.cloudinary.com/demo/image/upload/v1/2.jpg" },
];

interface GalleryWrite { table: string; method: string; body: any; prefer: string }

/** Stateful fakes for the gallery alert reads and writes, layered over installApi. */
async function installGallery(page: Page) {
  const state = {
    muted: [] as string[],
    overrides: [] as { album: string; subscribed: boolean }[],
    enabled: true,
    writes: [] as GalleryWrite[],
  };
  const preflight = (route: Route) =>
    route.fulfill({ status: 204, headers: { ...CORS, "access-control-allow-methods": "*", "access-control-allow-headers": "*" } });
  const wantsObject = (route: Route) => (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
  const record = (table: string, route: Route) => {
    const req = route.request();
    const w = { table, method: req.method(), body: req.postDataJSON(), prefer: req.headers()["prefer"] ?? "" };
    state.writes.push(w);
    return w;
  };

  await page.route("**/res.cloudinary.com/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("**/rest/v1/site_data**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return preflight(route);
    if (req.method() === "POST") {
      const { body } = record("site_data", route);
      if (body?.key === "gallery_muted_albums") state.muted = body.value;
      return route.fulfill({ status: 201, headers: CORS, body: "" });
    }
    // siteData batches same-tick reads into one `key=in.(a,b)` request; single reads use `key=eq.x`.
    const raw = new URL(req.url()).searchParams.get("key") ?? "";
    const keys = raw.startsWith("in.(") ? raw.slice(4, -1).split(",").map((k) => k.replace(/^"|"$/g, "")) : [raw.replace(/^eq\./, "")];
    const valueOf = (key: string) => (key === "gallery_images" ? GALLERY_PHOTOS : key === "gallery_muted_albums" ? state.muted : null);
    const rows = keys.flatMap((key) => (valueOf(key) == null ? [] : [{ key, value: valueOf(key) }]));
    return fulfill(route, wantsObject(route) ? rows[0] ?? null : rows);
  });
  await page.route("**/rest/v1/gallery_album_subscriptions**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return preflight(route);
    if (req.method() === "POST") {
      const { body, prefer } = record("gallery_album_subscriptions", route);
      for (const r of Array.isArray(body) ? body : [body]) {
        const i = state.overrides.findIndex((o) => o.album === r.album);
        if (i >= 0 && prefer.includes("ignore-duplicates")) continue;
        if (i >= 0) state.overrides.splice(i, 1);
        state.overrides.push({ album: r.album, subscribed: r.subscribed });
      }
      return route.fulfill({ status: 201, headers: CORS, body: "" });
    }
    return fulfill(route, state.overrides);
  });
  await page.route("**/rest/v1/players**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return preflight(route);
    if (req.method() === "PATCH") {
      const { body } = record("players", route);
      if (typeof body?.pref_notify_gallery === "boolean") state.enabled = body.pref_notify_gallery;
      return route.fulfill({ status: 204, headers: CORS, body: "" });
    }
    if (new URL(req.url()).searchParams.get("select") === "pref_notify_gallery") {
      const row = { pref_notify_gallery: state.enabled };
      return fulfill(route, wantsObject(route) ? row : [row]);
    }
    return route.fallback();
  });
  return state;
}

test("member controls new-photo alerts per album and for the whole gallery", async ({ page }) => {
  await installApi(page, MEMBER);
  const gallery = await installGallery(page);
  // An opt-out made with the old browser-only bell.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("legacy-seeded")) return;
    sessionStorage.setItem("legacy-seeded", "1");
    localStorage.setItem("gallery_unsubscriptions", JSON.stringify(["BPL-2024"]));
  });

  await page.goto("/legacy?filter=Open%20Tournament%20August%202026#albums");

  // On by default, with no setup by the member.
  const openOn = page.getByRole("button", { name: "Turn off alerts for Open Tournament August 2026" });
  await expect(openOn).toBeVisible();
  await expect(openOn).toHaveAttribute("aria-pressed", "true");

  // The old opt-out moves to the server without overwriting newer choices, then leaves storage.
  await expect(page.getByRole("button", { name: "Turn on alerts for BPL 2024" })).toBeVisible();
  expect(gallery.writes.find((w) => w.table === "gallery_album_subscriptions")).toMatchObject({
    prefer: expect.stringContaining("ignore-duplicates"),
    body: [{ user_id: MEMBER, album: "BPL-2024", subscribed: false }],
  });
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gallery_unsubscriptions"))).toBeNull();

  // Bundled albums never get uploads, so they have no bell; members can't mute for everyone.
  await expect(page.getByRole("button", { name: "Spectrum 2026" })).toBeVisible();
  await expect(page.getByRole("button", { name: /alerts for Spectrum 2026/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /for everyone/ })).toHaveCount(0);

  await openOn.click();
  await expect(page.getByRole("button", { name: "Turn on alerts for Open Tournament August 2026" })).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => gallery.overrides).toContainEqual({ album: "Open Tournament August 2026", subscribed: false });

  // Notification settings show the same choices under one collapsible
  // "Gallery photos" row, with "Turn all on / off" as the gallery-wide switch.
  await page.goto("/settings");
  await page.getByRole("button", { name: /Notification Settings/ }).click();
  const dialog = page.getByRole("dialog");
  const section = dialog.getByRole("button", { name: /Gallery photos/ });
  await expect(section).toContainText("0 of 2 albums");
  await expect(section).toHaveAttribute("aria-expanded", "false");
  await section.click();
  await expect(section).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByRole("switch", { name: "Alerts for Open Tournament August 2026" })).not.toBeChecked();
  const bpl = dialog.getByRole("switch", { name: "Alerts for BPL 2024" });
  await expect(bpl).not.toBeChecked();
  await bpl.click();
  await expect(bpl).toBeChecked();
  await expect.poll(() => gallery.overrides).toContainEqual({ album: "BPL-2024", subscribed: true });
  await expect(section).toContainText("1 of 2 albums");

  await dialog.getByRole("button", { name: "Turn all on" }).click();
  await expect(dialog.getByRole("switch", { name: "Alerts for Open Tournament August 2026" })).toBeChecked();
  await dialog.getByRole("button", { name: "Turn all off" }).click();
  await expect.poll(() => gallery.enabled).toBe(false);
  await expect(section).toContainText("Off");
  await expect(dialog.getByText("Off for every album, including new ones")).toBeVisible();
});

test("admin Home: attention, quick actions, recent activity, and old links still open", async ({ page }) => {
  const shots = process.env.ADMIN_SHOTS_DIR;
  await installApi(page, ADMIN, {
    tournaments: () => [],
    tournament_officials: () => [],
    tournament_matches: () => [],
    admin_logs: () => [
      { id: 2, admin_email: "admin@fixture.test", action: "PLAYER_APPROVED", details: null, created_at: "2026-11-23T09:00:00Z" },
      { id: 1, admin_email: "admin@fixture.test", action: "announcement_saved", details: null, created_at: "2026-11-22T09:00:00Z" },
    ],
    user_feedback: () => 3,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/admin");
  await expect(page).toHaveURL(/#overview$/);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Quick actions" })).toBeVisible();
  await expect(page.getByText("player approved")).toBeVisible();
  // Two sidebar groups, eight sections at most.
  const nav = page.locator("aside");
  await expect(nav.getByText("Club", { exact: true })).toBeVisible();
  await expect(nav.getByText("System", { exact: true }).first()).toBeVisible();
  await expect(nav.getByRole("button", { name: /Content & inbox/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/admin-home-desktop.png`, fullPage: true });

  // Quick action → Insights → Statistics.
  await page.getByRole("button", { name: /Club statistics/ }).click();
  await expect(page).toHaveURL(/#stats$/);
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Statistics", pressed: true })).toBeVisible();

  // Old bookmarks still land in the right place.
  await page.goto("/admin#feedback");
  await expect(page.getByRole("button", { name: "Inbox", pressed: true })).toBeVisible();
  await page.goto("/admin#features");
  await expect(page.getByRole("heading", { level: 1, name: "System" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Live Ops", pressed: true })).toBeVisible();

  // Phone: no sideways scroll on Home.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/admin#overview");
  await expect(page.getByRole("heading", { name: "Quick actions" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (shots) await page.screenshot({ path: `${shots}/admin-home-phone.png`, fullPage: true });
});

test("admin mutes an album's photo alerts for everyone", async ({ page }) => {
  await installApi(page, ADMIN);
  const gallery = await installGallery(page);
  await page.goto("/legacy?filter=BPL-2024#albums");

  const mute = page.getByRole("button", { name: "Mute BPL 2024 for everyone" });
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await mute.click();
  await expect(page.getByRole("button", { name: "Alert everyone about BPL 2024" })).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => gallery.muted).toEqual(["BPL-2024"]);
  expect(gallery.writes.find((w) => w.table === "site_data")?.body).toMatchObject({ key: "gallery_muted_albums", value: ["BPL-2024"] });
  // A muted album is off for members (the admin included) until they turn its bell back on.
  await expect(page.getByRole("button", { name: "Turn on alerts for BPL 2024" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn off alerts for Open Tournament August 2026" })).toBeVisible();
});

for (const theme of ["centre-court", "floodlight"] as const) {
  test(`member enters a category from My entry on a phone (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("app-theme", t as string), theme);
    const seen = await installApi(page, MEMBER, {
      tournaments: () => [{
        id: TOURNAMENT, name: "Winter Open", status: "upcoming", format_family: "OPEN_EVENT",
        categories: ["MS", "MD"], require_app_registration: true, show_participants: true,
        form_close_date: "2099-12-01T12:30:00Z", start_date: "2099-12-05", end_date: "2099-12-06",
      }],
      tournament_category_settings: () => [],
      tournament_matches: () => [],
      tournament_participants: () => [],
      "rpc:save_my_tournament_entries": () => ({ results: [{ category: "MS", status: "entered", participant_id: "p1" }] }),
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/tournaments/${TOURNAMENT}?panel=my-entry&cat=MD`);
    const md = page.getByTestId("entry-card-MD");
    await expect(md).toBeVisible();
    await expect(md.getByText("Enter with a partner")).toBeVisible();
    // Linked category first; every card fits the phone width.
    const cards = page.locator("[data-testid^='entry-card-']");
    await expect(cards.first()).toHaveAttribute("data-testid", "entry-card-MD");
    for (const box of await cards.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
      expect(box.right).toBeLessThanOrEqual(375);
    }
    await page.screenshot({ path: `test-results/my-entry-375-${theme}.png`, fullPage: true });
    await page.getByTestId("entry-card-MS").getByRole("button", { name: "Enter" }).click();
    await expect.poll(() => seen.rpcNames.includes("save_my_tournament_entries")).toBe(true);
    expect(seen.rpcs.find((r) => r.fn === "save_my_tournament_entries")?.body).toMatchObject({
      p_tournament_id: TOURNAMENT, p_entries: [{ category: "MS" }],
    });
    expectNoPrivatePlayerReads(seen);
  });
}

test("viewer sees a category's entries, status line and waitlist count", async ({ page }) => {
  await installApi(page, MEMBER, {
    tournaments: () => [{
      id: TOURNAMENT, name: "Winter Open", status: "upcoming", format_family: "OPEN_EVENT",
      categories: ["MD"], require_app_registration: true, show_participants: false,
      form_close_date: "2099-12-01T12:30:00Z", start_date: "2099-12-05", end_date: "2099-12-06",
    }],
    tournament_category_settings: () => [{ tournament_id: TOURNAMENT, category: "MD", entries_visibility: "as_entered", locked_at: null, opens_at: null, closes_at: null, max_entries: 8 }],
    tournament_matches: () => [],
    tournament_participants: () => [
      { id: "e1", tournament_id: TOURNAMENT, category: "MD", player_id: MEMBER, partner_id: null, display_name: "Fixture Member", seed: 1, looking_for_partner: true,
        player: { full_name: "Fixture Member", department: null, gender: "Male", is_guest: false }, partner: null },
      { id: "e2", tournament_id: TOURNAMENT, category: "MD", player_id: "p2", partner_id: "p3", display_name: "Asha & Bala", seed: 2, looking_for_partner: false,
        player: { full_name: "Asha", department: null }, partner: { full_name: "Bala", department: null } },
    ],
    "rpc:registration_waitlist_counts": () => [{ category: "MD", waiting: 1 }],
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/tournaments/${TOURNAMENT}/players?cat=MD`);
  await expect(page.getByTestId("category-status")).toHaveText("Open · closes Tue 1 Dec, 6 pm · 2 entered · 1 on the waitlist");
  await expect(page.getByText("Your entry")).toBeVisible();
  await expect(page.getByText("Looking for a partner")).toBeVisible();
  await page.screenshot({ path: "test-results/players-tab-375.png", fullPage: true });
});

for (const [theme, width] of [["paper", 375], ["smash", 1280]] as const) {
  test(`host opens the Registration view from a notice link (${theme}, ${width}px)`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("app-theme", t as string), theme);
    await installApi(page, MEMBER, {
      tournaments: () => [{
        id: TOURNAMENT, name: "Winter Open", status: "upcoming", format_family: "OPEN_EVENT", created_by: MEMBER,
        categories: ["MS", "MD"], require_app_registration: true, show_participants: true,
        form_close_date: "2099-12-01T12:30:00Z", start_date: "2099-12-05", end_date: "2099-12-06",
      }],
      tournament_category_settings: () => [],
      tournament_matches: () => [],
      tournament_participants: () => [
        { id: "e1", tournament_id: TOURNAMENT, category: "MD", player_id: "p1", partner_id: null, display_name: "Dev", seed: 1, source: "app", created_at: "2026-11-20T10:00:00Z",
          player: { full_name: "Dev", gender: "Male", is_guest: false }, partner: null },
      ],
      "rpc:registration_attention": () => ({ noPartner: [{ row_id: "e1", category: "MD", player_id: "p1", looking: false }], sharedPartner: [], partnerNotOnApp: [], genderMismatch: [], genderUnknown: [] }),
      "rpc:tournament_partner_conflicts": () => [],
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/tournaments/${TOURNAMENT}?panel=organizer&view=registration`);
    const view = page.getByTestId("registration-view");
    await expect(view).toBeVisible();
    await expect(view.getByTestId("category-row-MD")).toContainText("1 no partner · 0 shared");
    const box = await view.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `test-results/registration-view-${width}-${theme}.png`, fullPage: true });
  });
}

test("assigned organiser (not the creator) sees the Staff menu with Umpire, Referee and Organiser", async ({ page }) => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  await installApi(page, MEMBER, {
    tournaments: () => [{
      id: TOURNAMENT, name: "Staff Open", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN,
      categories: ["MS"], show_participants: true, show_brackets: true, start_date: day(-1), end_date: day(1),
    }],
    tournament_matches: () => [],
    tournament_officials: (url) =>
      url.searchParams.get("user_id") === `eq.${MEMBER}` || !url.searchParams.get("user_id")
        ? [
            { tournament_id: TOURNAMENT, user_id: MEMBER, role: "ORGANIZER" },
            { tournament_id: TOURNAMENT, user_id: MEMBER, role: "UMPIRE" },
            { tournament_id: TOURNAMENT, user_id: MEMBER, role: "REFEREE" },
          ]
        : [],
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/tournaments/${TOURNAMENT}`);
  // The staff menu was called "Manage" (the same word as the Manager page) until 14 Dec 2026.
  const manage = page.getByRole("navigation", { name: "Tournament sections" }).getByRole("button", { name: /Staff/ });
  await expect(manage).toBeVisible({ timeout: 30_000 }).catch(async (e) => {
    await dumpAppErrors(page);
    await page.screenshot({ path: "test-results/organiser-manage-missing.png", fullPage: true });
    throw e;
  });
  await manage.scrollIntoViewIfNeeded();
  const box = await manage.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  await page.screenshot({ path: "test-results/organiser-manage-360.png" });
  await manage.click();
  await expect(page.getByRole("menuitem", { name: "Organiser" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Umpire" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Referee" })).toBeVisible();
});

test("organiser (not admin) runs their tournament in the Tournament Manager: bye walkover, fill courts", async ({ page }) => {
  const OTHER = "00000000-0000-4000-8000-000000000202";
  const base = { tournament_id: TOURNAMENT, category: "MS", status: "scheduled", score: null, sets_history: null, winner_side: null,
    court_number: null, scheduled_at: null, started_at: null, ended_at: null, player2_id: null, player3_id: null, player4_id: null,
    advances_to_match: null, advances_to_position: null, advances_to_match_loser: null, advances_to_position_loser: null };
  const matches = [
    { ...base, id: "00000000-0000-4000-8000-000000000501", match_code: "MS_RD1_01", round: 1, round_name: "Round 1", match_number: 1,
      team1_label: "Abhishek Sampath", team2_label: "Buffer Player", player1_id: MEMBER },
    { ...base, id: "00000000-0000-4000-8000-000000000502", match_code: "MS_RD1_02", round: 1, round_name: "Round 1", match_number: 2,
      team1_label: "Ravi Kumar", team2_label: "Om Prakash", player1_id: null },
    { ...base, id: "00000000-0000-4000-8000-000000000503", match_code: "MS_RD1_03", round: 1, round_name: "Round 1", match_number: 3,
      team1_label: "Kiran Rao", team2_label: "Dev Shah", player1_id: null },
    { ...base, id: "00000000-0000-4000-8000-000000000504", match_code: "MS_REP_01", round: 2, round_name: "Repechage", match_number: 1,
      team1_label: "Loser of MS_RD1_02", team2_label: "Loser of MS_RD1_03", player1_id: null },
  ];
  const writes: { method: string; url: string; body: unknown }[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/rest/v1/tournament_matches") && r.method() === "PATCH") writes.push({ method: "PATCH", url: r.url(), body: r.postDataJSON() });
  });
  const seen = await installApi(page, MEMBER, {
    // created_by filter (useManagedTournaments): neither tournament is the member's own.
    tournaments: (url) => url.searchParams.get("created_by")?.includes(MEMBER) ? [] : [
      { id: TOURNAMENT, name: "Staff Open", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN, categories: ["MS"],
        start_date: "2026-12-06", end_date: "2026-12-07", created_at: "2026-12-01T00:00:00Z", estimated_match_minutes: 30, min_rest_minutes: 15 },
      { id: OTHER, name: "Someone Else's Cup", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN, categories: ["MS"],
        start_date: "2026-12-06", end_date: "2026-12-07", created_at: "2026-12-02T00:00:00Z" },
    ],
    tournament_officials: (url) => {
      const who = url.searchParams.get("user_id") ?? "";
      const role = url.searchParams.get("role") ?? "";
      if (who && !who.includes(MEMBER)) return [];
      if (role && role !== "eq.ORGANIZER") return [];
      return [{ tournament_id: TOURNAMENT, user_id: MEMBER, role: "ORGANIZER" }];
    },
    tournament_matches: () => matches,
    tournament_participants: () => [],
    tournament_round_rules: () => [],
    "rpc:record_tournament_walkover": () => null,
  });

  await page.goto(`/tournament-admin?id=${TOURNAMENT}#tournaments/draw`);
  await expect(page.getByText("Access Denied")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Tournament Manager" })).toBeVisible({ timeout: 30_000 }).catch(async (e) => {
    await dumpAppErrors(page);
    throw e;
  });
  await expect(page.getByText("Someone Else's Cup")).toHaveCount(0);

  // The Buffer Player match: one tap records the walkover for the real entry.
  const bye = page.getByRole("status").filter({ hasText: "against a bye or Buffer Player" });
  await expect(bye).toContainText("Abhishek Sampath");
  await bye.getByRole("button", { name: "Record walkovers" }).click();
  await expect.poll(() => seen.rpcs.find((r) => r.fn === "record_tournament_walkover")?.body).toMatchObject({
    p_match_id: matches[0].id,
    p_winner_side: 1,
  });

  // Schedule: draft courts for the two ready Round 1 matches, then save them.
  await page.goto(`/tournament-admin?id=${TOURNAMENT}#tournaments/schedule`);
  const fill = page.getByTestId("fill-courts");
  await expect(fill).toContainText("(2 ready)", { timeout: 30_000 });
  await fill.getByLabel("Courts to fill").fill("C1, C2");
  await fill.getByLabel("Start time").fill("2026-12-06T09:00");
  await fill.getByRole("button", { name: "Draft schedule" }).click();
  await fill.getByRole("button", { name: "Save drafts (2)" }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes.map((w) => (w.body as any).court_number).sort()).toEqual(["C1", "C2"]);
  expect(new Set(writes.map((w) => (w.body as any).scheduled_at)).size).toBe(1);
});

test("organiser's Now view: next match for a free court, running late, check-in QR code", async ({ page }) => {
  const soon = (mins: number) => new Date(Date.now() + mins * 60_000).toISOString();
  const base = { tournament_id: TOURNAMENT, category: "MS", round: 1, round_name: "Round 1", score: null, sets_history: null, winner_side: null,
    started_at: null, ended_at: null, player1_id: null, player2_id: null, player3_id: null, player4_id: null };
  const matches = [
    { ...base, id: "00000000-0000-4000-8000-000000000601", match_code: "MS_RD1_01", match_number: 1, status: "in_progress",
      court_number: "1", scheduled_at: soon(-20), started_at: soon(-15), team1_label: "Asha Rao", team2_label: "Bina Das" },
    { ...base, id: "00000000-0000-4000-8000-000000000602", match_code: "MS_RD1_02", match_number: 2, status: "scheduled",
      court_number: "2", scheduled_at: soon(30), team1_label: "Ravi Kumar", team2_label: "Om Prakash" },
    { ...base, id: "00000000-0000-4000-8000-000000000603", match_code: "MS_RD1_03", match_number: 3, status: "scheduled",
      court_number: "2", scheduled_at: soon(60), team1_label: "Kiran Rao", team2_label: "Dev Shah" },
  ];
  const calls: unknown[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/functions/v1/call-to-court")) calls.push(r.postDataJSON());
  });
  const seen = await installApi(page, MEMBER, {
    tournaments: (url) => url.searchParams.get("created_by")?.includes(MEMBER) ? [] : [{
      id: TOURNAMENT, name: "Staff Open", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN, categories: ["MS"],
      show_participants: true, show_brackets: true, start_date: "2026-12-06", end_date: "2026-12-07", min_rest_minutes: 15,
    }],
    tournament_officials: (url) => {
      const role = url.searchParams.get("role") ?? "";
      if (role && role !== "eq.ORGANIZER") return [];
      return [{ tournament_id: TOURNAMENT, user_id: MEMBER, role: "ORGANIZER" }];
    },
    tournament_matches: () => matches,
    tournament_participants: () => [],
    tournament_checkins: () => [],
    "rpc:shift_tournament_schedule": () => ({ moved: 2, minutes: 25, court: "2" }),
  });
  await page.setViewportSize({ width: 390, height: 860 });
  await page.goto(`/tournaments/${TOURNAMENT}?panel=organizer`);

  // Court 2 is free: its next booked match, one tap to put it on and call.
  const nextUp = page.getByTestId("courts-next-up");
  await expect(nextUp).toContainText("Court 2 is free", { timeout: 30_000 }).catch(async (e) => {
    await dumpAppErrors(page);
    await page.screenshot({ path: "test-results/court-tools-missing.png", fullPage: true });
    throw e;
  });
  await expect(nextUp).toContainText("MS_RD1_02");
  await expect(nextUp).toContainText("Players aren't on the app, so call them in person");
  await page.screenshot({ path: "test-results/court-tools-now.png", fullPage: true });
  await nextUp.getByRole("button", { name: "Put on Court 2 & call" }).click();
  await expect.poll(() => calls[0]).toMatchObject({ match_id: matches[1].id });

  // Running late: Court 2, 25 minutes later.
  const late = page.getByTestId("running-late");
  await late.getByLabel("Court to move").selectOption("2");
  await late.getByLabel("Minutes to move").fill("25");
  await expect(late).toContainText("2 matches on Court 2 haven't started yet");
  await late.getByRole("button", { name: "Move 2 matches 25 min later" }).click();
  await expect.poll(() => seen.rpcs.find((r) => r.fn === "shift_tournament_schedule")?.body).toEqual({
    p_tournament_id: TOURNAMENT,
    p_minutes: 25,
    p_court: "2",
  });

  // One check-in QR code for the venue.
  const qr = page.getByTestId("checkin-qr-code");
  const download = page.waitForEvent("download");
  await qr.getByRole("button", { name: "Download QR code (PDF)" }).click();
  expect((await download).suggestedFilename()).toMatch(/^check-in-qr.*\.pdf$/);
});

test("player scans the venue QR code: checked in at their match's court, can tap another", async ({ page }) => {
  const seen = await installApi(page, MEMBER, {
    tournaments: () => [{ id: TOURNAMENT, name: "Staff Open", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN, min_rest_minutes: 15 }],
    tournament_matches: () => [
      {
        id: "00000000-0000-4000-8000-000000000701", tournament_id: TOURNAMENT, match_code: "MS_RD1_05", category: "MS", round: 1,
        round_name: "Round 1", match_number: 5, status: "scheduled", court_number: "C1", scheduled_at: new Date(Date.now() + 30 * 60_000).toISOString(),
        started_at: null, ended_at: null, team1_label: "Member One", team2_label: "Rival Two", player1_id: MEMBER, player2_id: RIVAL,
        player3_id: null, player4_id: null,
      },
      {
        id: "00000000-0000-4000-8000-000000000702", tournament_id: TOURNAMENT, match_code: "MS_RD1_06", category: "MS", round: 1,
        round_name: "Round 1", match_number: 6, status: "scheduled", court_number: "3", scheduled_at: null,
        started_at: null, ended_at: null, team1_label: "X", team2_label: "Y", player1_id: null, player2_id: null,
        player3_id: null, player4_id: null,
      },
    ],
    "rpc:tournament_court_checkin": () => ({ checked_in: true }),
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/tournaments/${TOURNAMENT}/court`);
  await expect(page.getByText("You're at Court 1")).toBeVisible({ timeout: 30_000 }).catch(async (e) => {
    await dumpAppErrors(page);
    await page.screenshot({ path: "test-results/court-qr-page.png", fullPage: true });
    throw e;
  });
  const courtCalls = () => seen.rpcs.filter((r) => r.fn === "tournament_court_checkin");
  expect(courtCalls()).toHaveLength(1);
  expect(courtCalls()[0].body).toEqual({ p_tournament_id: TOURNAMENT, p_player_id: MEMBER, p_court: "1" });

  // Standing at Court 3 instead: one tap.
  await page.getByRole("group", { name: "Court you're at" }).getByRole("button", { name: "Court 3" }).click();
  await expect(page.getByText("You're at Court 3")).toBeVisible();
  expect(courtCalls()[1].body).toMatchObject({ p_court: "3" });
  await expect(page.getByText("Your match is on Court 1, but you're marked at Court 3. Please go to Court 1.")).toBeVisible();
  await page.screenshot({ path: "test-results/court-qr-page.png", fullPage: true });
});

test("organiser links typed-in entries to app accounts and approves a claim", async ({ page }) => {
  const E1 = "00000000-0000-4000-8000-000000000801";
  const E2 = "00000000-0000-4000-8000-000000000802";
  const E3 = "00000000-0000-4000-8000-000000000803";
  const seen = await installApi(page, MEMBER, {
    tournaments: (url) => url.searchParams.get("created_by")?.includes(MEMBER) ? [] : [{
      id: TOURNAMENT, name: "Staff Open", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN, categories: ["MS"],
      start_date: "2026-12-06", end_date: "2026-12-07", created_at: "2026-12-01T00:00:00Z",
    }],
    tournament_officials: (url) => {
      const role = url.searchParams.get("role") ?? "";
      if (role && role !== "eq.ORGANIZER") return [];
      return [{ tournament_id: TOURNAMENT, user_id: MEMBER, role: "ORGANIZER" }];
    },
    tournament_participants: () => [
      { id: E1, tournament_id: TOURNAMENT, category: "MS", display_name: "Asha Rao", player_id: null, partner_id: null, seed: 1 },
      { id: E2, tournament_id: TOURNAMENT, category: "MS", display_name: "Unknown Person", player_id: null, partner_id: null, seed: 2 },
      { id: E3, tournament_id: TOURNAMENT, category: "MS", display_name: "Bina Iyer", player_id: null, partner_id: null, seed: 3 },
    ],
    tournament_entry_claims: () => [
      { id: "c1", tournament_id: TOURNAMENT, participant_id: E3, player_id: RIVAL, role: "player", status: "pending", created_at: "2026-12-06T00:00:00Z" },
    ],
    tournament_matches: () => [],
    tournament_round_rules: () => [],
    "rpc:link_tournament_entry": () => ({ linked: true, slots: 2 }),
  });

  await page.goto(`/tournament-admin?id=${TOURNAMENT}#tournaments/participants`);
  const panel = page.getByTestId("link-accounts");
  await expect(panel).toContainText("3 of 3 entries aren't on an app account", { timeout: 30_000 }).catch(async (e) => {
    await dumpAppErrors(page);
    await page.screenshot({ path: "test-results/link-accounts.png", fullPage: true });
    throw e;
  });
  await page.screenshot({ path: "test-results/link-accounts.png", fullPage: true });

  // A player's "This is me": approve it.
  await expect(panel).toContainText('says they are "Bina Iyer"');
  await panel.getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => seen.rpcs.find((r) => r.fn === "link_tournament_entry")?.body).toEqual({
    p_participant_id: E3, p_player_id: RIVAL, p_partner_id: null, p_claim_id: "c1",
  });

  // Exact names link in one go, after a confirmation.
  await panel.getByRole("button", { name: /Link \d exact match/ }).click();
  await page.getByRole("button", { name: /^Link \d$/ }).click();
  await expect.poll(() => seen.rpcs.filter((r) => r.fn === "link_tournament_entry").map((r) => (r.body as any).p_participant_id)).toContain(E1);
});

test("player taps This is me on an entry typed in with their name", async ({ page }) => {
  const E1 = "00000000-0000-4000-8000-000000000901";
  const seen = await installApi(page, MEMBER, {
    tournaments: () => [{ id: TOURNAMENT, name: "Staff Open", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN,
      categories: ["MS"], show_participants: true, show_brackets: true }],
    tournament_participants: () => [
      { id: E1, tournament_id: TOURNAMENT, category: "MS", display_name: "Asha Rao", player_id: null, partner_id: null, seed: null, player: null, partner: null },
      { id: "00000000-0000-4000-8000-000000000902", tournament_id: TOURNAMENT, category: "MS", display_name: "Someone Else", player_id: null, partner_id: null, seed: null, player: null, partner: null },
    ],
    tournament_entry_claims: () => [],
    tournament_matches: () => [],
    "rpc:claim_tournament_entry": () => ({ claimed: true, claim_id: "c9" }),
  });
  await page.setViewportSize({ width: 390, height: 860 });
  await page.goto(`/tournaments/${TOURNAMENT}/players`);
  const mine = page.getByRole("button", { name: "This is me" });
  await expect(mine).toHaveCount(1, { timeout: 30_000 }).catch(async (e) => {
    await dumpAppErrors(page);
    await page.screenshot({ path: "test-results/this-is-me.png", fullPage: true });
    throw e;
  });
  await mine.click();
  await expect.poll(() => seen.rpcs.find((r) => r.fn === "claim_tournament_entry")?.body).toEqual({
    p_participant_id: E1, p_player_id: MEMBER, p_role: "player",
  });
  await expect(page.getByText("Waiting for the organisers")).toBeVisible();
  await page.screenshot({ path: "test-results/this-is-me.png", fullPage: true });
});

test("an umpire scanning the venue QR code gets a shortcut to scoring, not an error", async ({ page }) => {
  const seen = await installApi(page, MEMBER, {
    tournaments: () => [{ id: TOURNAMENT, name: "Staff Open", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN }],
    tournament_matches: () => [],
    tournament_officials: () => [{ tournament_id: TOURNAMENT, user_id: MEMBER, role: "UMPIRE" }],
  });
  await page.goto(`/tournaments/${TOURNAMENT}/court`);
  await expect(page.getByTestId("official-shortcut")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: "Score a match" })).toBeVisible();
  await expect(page.getByText("Not checked in")).toHaveCount(0);
  expect(seen.rpcs.filter((r) => r.fn === "tournament_checkin" || r.fn === "tournament_court_checkin")).toHaveLength(0);
});

// ── 15 Dec 2026 club features (second batch): one smoke journey each ───────
test.describe("club features 15 Dec", () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
  const tournamentRow = (extra: Record<string, unknown> = {}) => ({
    id: TOURNAMENT, name: "Club Open", status: "active", format_family: "OPEN_EVENT", created_by: ADMIN,
    categories: ["WS", "MD"], start_date: day(-1), end_date: day(1), counts_for_elo: true, club_night: false,
    show_participants: true, show_brackets: true, venue: "Gymkhana", ...extra,
  });
  const scheduled = {
    id: "s1", tournament_id: TOURNAMENT, status: "scheduled", category: "WS", match_code: "WS_QF_01", round: 1, match_number: 1,
    round_name: "Quarter-final", player1_id: MEMBER, player2_id: RIVAL, player3_id: null, player4_id: null,
    team1_label: "Asha Rao", team2_label: "Bina Iyer", winner_side: null, score: null, sets_history: null,
    court_number: "C2", scheduled_at: inMinutes(40), created_at: "2026-12-01T00:00:00Z",
  };
  const pageErrors = (page: Page) => {
    const errs: string[] = [];
    page.on("pageerror", (e) => errs.push(e.message));
    return errs;
  };

  test("season race lists the points table with me highlighted", async ({ page }) => {
    const errs = pageErrors(page);
    await installApi(page, MEMBER, {
      "rpc:season_standings": () => [
        { player_id: MEMBER, full_name: "Asha Rao", avatar_url: null, points: 85, wins: 4, titles: 1, finals: 1, entries: 3, tournaments: 2 },
        { player_id: RIVAL, full_name: "Bina Iyer", avatar_url: null, points: 60, wins: 3, titles: 0, finals: 1, entries: 3, tournaments: 2 },
      ],
    });
    await page.goto("/players?tab=rankings&view=season&season=2026");
    await expect(page.getByText("85").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Bina Iyer").first()).toBeVisible();
    await page.screenshot({ path: "test-results/dec15/season.png", fullPage: true });
    expect(errs).toEqual([]);
  });

  test("tournament recap shows my matches and finish", async ({ page }) => {
    const errs = pageErrors(page);
    await installApi(page, MEMBER, {
      tournaments: () => [tournamentRow({ status: "completed", start_date: day(-5), end_date: day(-4) })],
      tournament_matches: () => H2H_MATCHES.map((m) => ({ ...m, team1_label: m.player1_id === MEMBER ? "Asha Rao" : "Bina Iyer", team2_label: m.player2_id === MEMBER ? "Asha Rao" : "Bina Iyer", round: m.round_name === "Final" ? 2 : 1, advances_to_match: m.round_name === "Final" ? null : "WS_F_01", advances_to_match_loser: null })),
    });
    await page.goto(`/tournaments/${TOURNAMENT}/recap`);
    await expect(page.getByText(/Bina Iyer/).first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: "test-results/dec15/recap.png", fullPage: true });
    expect(errs).toEqual([]);
  });

  test("prize ceremony reveals the podium step by step", async ({ page }) => {
    const errs = pageErrors(page);
    await installApi(page, MEMBER, {
      tournaments: () => [tournamentRow({ status: "completed" })],
      tournament_matches: () => H2H_MATCHES.map((m) => ({ ...m, team1_label: m.player1_id === MEMBER ? "Asha Rao" : "Bina Iyer", team2_label: m.player2_id === MEMBER ? "Asha Rao" : "Bina Iyer", round: m.round_name === "Final" ? 2 : 1, advances_to_match: m.round_name === "Final" ? null : "WS_F_01", advances_to_match_loser: null })),
    });
    await page.goto(`/tournaments/${TOURNAMENT}/ceremony`);
    const next = page.getByRole("button", { name: "Next" });
    await expect(next).toBeEnabled({ timeout: 30_000 });
    const stage = page.getByRole("main", { name: /Ceremony stage/ });
    // Silver first, then gold: the winner is not on stage until the last reveal.
    await expect(stage.getByText("Asha Rao")).toHaveCount(0);
    // Arrow keys, as on a projector laptop (the dev-only query devtools button covers Next).
    for (let i = 0; i < 3 && (await stage.getByText("Asha Rao").count()) === 0; i++) await page.keyboard.press("ArrowRight");
    await expect(stage.getByText("Asha Rao").first()).toBeVisible();
    await expect(stage.getByText("Bina Iyer").first()).toBeVisible();
    await page.waitForTimeout(900); // names fade in over 700 ms
    await page.screenshot({ path: "test-results/dec15/ceremony.png" });
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("Congratulations to every medal winner")).toBeVisible();
    expect(errs).toEqual([]);
  });

  test("print page lays out a score sheet per match", async ({ page }) => {
    const errs = pageErrors(page);
    await installApi(page, ADMIN, { tournaments: () => [tournamentRow()], tournament_matches: () => [scheduled] });
    await page.goto(`/tournaments/${TOURNAMENT}/print`);
    await expect(page.getByText("WS_QF_01").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /print/i }).first()).toBeVisible();
    await page.screenshot({ path: "test-results/dec15/print.png", fullPage: true });
    expect(errs).toEqual([]);
  });

  test("umpire practice runs without an official role and saves nothing", async ({ page }) => {
    const errs = pageErrors(page);
    const seen = await installApi(page, MEMBER);
    await page.goto("/umpire?practice=1");
    await expect(page.getByText("Practice: nothing is saved").first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: "test-results/dec15/practice.png", fullPage: true });
    expect(seen.rpcNames.filter((n) => /upsert_live|submit_tournament|start_tournament/.test(n))).toEqual([]);
    expect(errs).toEqual([]);
  });

  test("a member can offer to umpire from the tournament overview", async ({ page }) => {
    const errs = pageErrors(page);
    await installApi(page, MEMBER, {
      tournaments: () => [tournamentRow({ start_date: day(2), end_date: day(3) })],
      tournament_officials: () => [],
      tournament_official_volunteers: () => [],
    });
    await page.goto(`/tournaments/${TOURNAMENT}/overview`);
    await expect(page.getByText(/Help as an umpire or referee/i).first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: "test-results/dec15/volunteer.png", fullPage: true });
    expect(errs).toEqual([]);
  });

  test("Club Night console offers the join QR and the draw", async ({ page }) => {
    const errs = pageErrors(page);
    await installApi(page, ADMIN, {
      tournaments: () => [tournamentRow({ status: "upcoming", club_night: true, start_date: day(0), end_date: day(0), categories: ["MS"], require_app_registration: true })],
      tournament_participants: () => [
        { id: "00000000-0000-4000-8000-000000000a01", tournament_id: TOURNAMENT, category: "MS", player_id: MEMBER, partner_id: null, display_name: null, seed: null, entry_status: "confirmed", player: { id: MEMBER, full_name: "Asha Rao" }, partner: null },
        { id: "00000000-0000-4000-8000-000000000a02", tournament_id: TOURNAMENT, category: "MS", player_id: RIVAL, partner_id: null, display_name: null, seed: null, entry_status: "confirmed", player: { id: RIVAL, full_name: "Bina Iyer" }, partner: null },
      ],
    });
    await page.goto(`/tournaments/${TOURNAMENT}/club-night`);
    await expect(page.getByRole("button", { name: /make the draw/i }).first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: "test-results/dec15/clubnight.png", fullPage: true });
    expect(errs).toEqual([]);
  });

  test("calendar card hands out a subscribe link", async ({ page }) => {
    const errs = pageErrors(page);
    const seen = await installApi(page, MEMBER, { calendar_feed_tokens: () => [], "rpc:my_calendar_token": () => "abc123token" });
    await page.goto("/my-matches");
    const get = page.getByRole("button", { name: /calendar link/i }).first();
    await expect(get).toBeVisible({ timeout: 30_000 });
    await get.click();
    await expect.poll(() => seen.rpcNames.includes("my_calendar_token")).toBe(true);
    await expect(page.locator('a[href^="webcal://"]').first()).toBeVisible();
    await page.screenshot({ path: "test-results/dec15/calendar.png", fullPage: true });
    expect(errs).toEqual([]);
  });

  test("rated match page shows what the result could do to ratings", async ({ page }) => {
    const errs = pageErrors(page);
    const rated = { ...scheduled, id: "00000000-0000-4000-8000-000000000b01" };
    await installApi(page, MEMBER, { tournaments: () => [tournamentRow()], tournament_matches: () => [rated] });
    await page.goto(`/tournaments/${TOURNAMENT}/matches/${rated.id}`);
    await expect(page.getByText(/Win: about/).first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: "test-results/dec15/rating.png", fullPage: true });
    expect(errs).toEqual([]);
  });

  test("organiser sees the umpire rota in the Manager", async ({ page }) => {
    const errs = pageErrors(page);
    await installApi(page, ADMIN, {
      tournaments: () => [tournamentRow()],
      tournament_officials: () => [{ id: "o1", tournament_id: TOURNAMENT, user_id: RIVAL, role: "UMPIRE", user: { id: RIVAL, full_name: "Bina Iyer", avatar_url: null } }],
      umpire_assignments: () => [],
      tournament_official_volunteers: () => [],
    });
    await page.goto(`/tournament-admin?id=${TOURNAMENT}&tab=officials`);
    await expect(page.getByRole("heading", { name: "Umpire rota" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Add slot" })).toBeVisible();
    await page.screenshot({ path: "test-results/dec15/rota.png", fullPage: true });
    expect(errs).toEqual([]);
  });
});
