import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain .mjs build script without type declarations
import { ROUTE_PAGES, writeRoutePages } from "../../scripts/write-route-pages.mjs";

const appSource = fs.readFileSync(path.resolve(__dirname, "../../client/src/App.tsx"), "utf-8");

describe("write-route-pages", () => {
  it("only lists screens that App.tsx really routes (not redirects)", () => {
    for (const route of ROUTE_PAGES as string[]) {
      const line = appSource.split("\n").find((l) => l.includes(`<Route path="/${route}"`));
      expect(line, `/${route} is routed in App.tsx`).toBeTruthy();
      expect(line, `/${route} is not a redirect`).not.toMatch(/window\.location\.(href|replace)/);
    }
  });

  it("copies index.html to 404.html and one page per route", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "route-pages-"));
    fs.writeFileSync(path.join(dir, "index.html"), "<html>app</html>");
    const written = writeRoutePages(dir) as string[];
    expect(written).toContain("tournaments.html");
    expect(fs.readFileSync(path.join(dir, "players.html"), "utf-8")).toBe("<html>app</html>");
    expect(fs.readFileSync(path.join(dir, "404.html"), "utf-8")).toBe("<html>app</html>");
  });

  it("refuses when a folder would shadow a route page", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "route-pages-"));
    fs.writeFileSync(path.join(dir, "index.html"), "x");
    fs.mkdirSync(path.join(dir, "club"));
    expect(() => writeRoutePages(dir)).toThrow(/club/);
  });
});
