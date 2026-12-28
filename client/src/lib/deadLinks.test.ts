import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { retiredRouteTarget } from "./sectionRedirects";

/** Every fixed in-app link must have a page: a dead one opens the 404 screen. */
const SRC = resolve(import.meta.dirname, "..");
const LINK = /(?:\bhref=|\bto=|\bhref:\s*|\bnavigate\(|\bsetLocation\()\{?["'`](\/[A-Za-z][^"'`$]*)["'`]/g;

function sourceFiles(): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => join(SRC, f));
}

const routes = [...readFileSync(join(SRC, "App.tsx"), "utf8").matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]);
/** "/tv/draw/:id?" → a pattern matching /tv/draw and /tv/draw/x, as the router does. */
const patterns = routes.map(
  (r) => new RegExp(`^${r.replace(/\/(?::\w+|\*)\?/g, "(?:/[^/]+)?").replace(/:\w+/g, "[^/]+")}/?$`, "i"),
);
const hasRoute = (path: string) => patterns.some((p) => p.test(path));

describe("in-app links", () => {
  it("all point at a real route, not a retired address or the 404 screen", () => {
    const links = sourceFiles().flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(LINK)].map((m) => ({ file, path: m[1].split(/[?#]/)[0] })),
    );
    expect(links.length).toBeGreaterThan(50);
    expect(links.filter((l) => !hasRoute(l.path))).toEqual([]);
  });

  it("retired addresses never shadow a real route and land on one", () => {
    for (const path of ["/events", "/rankings", "/matches", "/feed/live", "/about", "/login"]) {
      expect(hasRoute(path)).toBe(false);
      expect(hasRoute(retiredRouteTarget(path)!.split("?")[0])).toBe(true);
    }
  });
});
