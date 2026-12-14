import { expect, test, type Page } from "@playwright/test";

const SHOTS = process.env.SHOT_DIR ?? "test-results/officials";

async function open(page: Page) {
  await page.goto("/test-umpire-engine");
  const dismissTour = page.getByRole("button", { name: "Dismiss tour" });
  if (await dismissTour.isVisible().catch(() => false)) await dismissTour.click();
  await expect(page.getByTestId("t1-score").first()).toBeVisible();
}

test.describe("Optional full-screen scoring", () => {
  test("is off until chosen, works in landscape, and undo takes the rally off the side that won it", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page);
    // Optional: the normal screen first, with the choice offered.
    await expect(page.getByTestId("umpire-fullscreen")).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/1-normal-landscape.png` });

    await page.getByTestId("fullscreen-enter").click();
    const fs = page.getByTestId("umpire-fullscreen");
    await expect(fs).toBeVisible();
    // Covers the whole viewport.
    const box = await fs.boundingBox();
    expect(box && Math.round(box.width)).toBe(844);
    expect(box && Math.round(box.height)).toBe(390);
    // Landscape: the halves sit side by side.
    const b1 = await page.getByTestId("fullscreen-point-t1").boundingBox();
    const b2 = await page.getByTestId("fullscreen-point-t2").boundingBox();
    expect(b1 && b2 && b2.x > b1.x + b1.width - 5).toBeTruthy();
    expect(b1 && b2 && Math.abs(b1.y - b2.y) < 5).toBeTruthy();

    await page.getByTestId("fullscreen-point-t1").click();
    await page.getByTestId("fullscreen-point-t1").click();
    await page.getByTestId("fullscreen-point-t2").click();
    await expect(page.getByTestId("fullscreen-score-t1")).toHaveText("2");
    await expect(page.getByTestId("fullscreen-score-t2")).toHaveText("1");
    await page.screenshot({ path: `${SHOTS}/2-fullscreen-landscape.png` });

    // Undo removes the last rally from side 2 (who won it), not side 1.
    await page.getByTestId("fullscreen-undo").click();
    await expect(page.getByTestId("fullscreen-score-t2")).toHaveText("0");
    await expect(page.getByTestId("fullscreen-score-t1")).toHaveText("2");

    // Exit returns to the normal screen with the same score.
    await page.getByTestId("fullscreen-exit").click();
    await expect(page.getByTestId("umpire-fullscreen")).toHaveCount(0);
    await expect(page.getByTestId("t1-score").first()).toHaveText("2");
  });

  test("stacks the halves in portrait, and Back leaves full screen before the page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await page.getByTestId("fullscreen-enter").click();
    await expect(page.getByTestId("umpire-fullscreen")).toBeVisible();
    const b1 = await page.getByTestId("fullscreen-point-t1").boundingBox();
    const b2 = await page.getByTestId("fullscreen-point-t2").boundingBox();
    expect(b1 && b2 && b2.y > b1.y + b1.height - 5).toBeTruthy();
    await page.getByTestId("fullscreen-point-t2").click();
    await expect(page.getByTestId("fullscreen-score-t2")).toHaveText("1");
    await page.screenshot({ path: `${SHOTS}/3-fullscreen-portrait.png` });

    await page.goBack();
    await expect(page.getByTestId("umpire-fullscreen")).toHaveCount(0);
    await expect(page).toHaveURL(/test-umpire-engine/);
    await expect(page.getByTestId("t2-score").first()).toHaveText("1");
  });

  test("remembers the choice for the next match, and turning it off sticks", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page);
    await page.getByTestId("fullscreen-enter").click();
    await expect(page.getByTestId("umpire-fullscreen")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("umpire-fullscreen")).toBeVisible();
    await page.getByTestId("fullscreen-exit").click();
    await page.reload();
    await expect(page.getByTestId("t1-score").first()).toBeVisible();
    await expect(page.getByTestId("umpire-fullscreen")).toHaveCount(0);
  });

  test("the normal screen has a big Undo last rally button", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await page.getByTestId("btn-add-point-t2").first().click();
    await page.getByTestId("btn-add-point-t1").first().click();
    await expect(page.getByTestId("t1-score").first()).toHaveText("1");
    const undo = page.getByTestId("btn-undo-rally");
    const ub = await undo.boundingBox();
    expect(ub && ub.height >= 43).toBeTruthy();
    await undo.click();
    await expect(page.getByTestId("t1-score").first()).toHaveText("0");
    await expect(page.getByTestId("t2-score").first()).toHaveText("1");
  });
});

test.describe("Full-screen scoring stays on top", () => {
  test("the bottom bar is not covered by the app bar, and the interval dialog shows above full screen", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page);
    await page.getByTestId("fullscreen-enter").click();
    await expect(page.getByTestId("umpire-fullscreen")).toBeVisible();

    // The button under its own centre is the button itself (nothing drawn over it).
    const fault = page.getByRole("button", { name: "Service fault" });
    const onTop = await fault.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (hit === el || el.contains(hit));
    });
    expect(onTop).toBe(true);
    await page.screenshot({ path: `${SHOTS}/4-fullscreen-on-top.png` });

    // The mid-game interval at 11: its dialog appears over the full-screen layout.
    for (let i = 0; i < 11; i++) await page.getByTestId("fullscreen-point-t1").click();
    const dialogButton = page.getByRole("button", { name: /Resume Play|Ends Changed/ });
    await expect(dialogButton).toBeVisible();
    const dialogOnTop = await dialogButton.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (hit === el || el.contains(hit));
    });
    expect(dialogOnTop).toBe(true);
    await page.screenshot({ path: `${SHOTS}/5-fullscreen-interval.png` });
    await dialogButton.click();
    // Back to scoring, still full screen.
    await expect(page.getByTestId("umpire-fullscreen")).toBeVisible();
    await expect(page.getByTestId("fullscreen-score-t1")).toHaveText("11");
    await page.getByTestId("fullscreen-point-t2").click();
    await expect(page.getByTestId("fullscreen-score-t2")).toHaveText("1");
  });
});
