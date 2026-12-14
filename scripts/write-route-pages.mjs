/**
 * GitHub Pages has no SPA fallback: any address without a file is answered by
 * 404.html with HTTP status 404. The app still works, but search engines skip
 * 404 pages and some link previews (WhatsApp) refuse them.
 *
 * Pages serves "<name>.html" for the extension-less address "/<name>", so a
 * copy of index.html per top-level screen turns those addresses into normal
 * 200 responses. Deeper addresses (a tournament, a player) still go through
 * 404.html. Run after `vite build`: node scripts/write-route-pages.mjs [distDir]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Real top-level screens (not redirects); keep in step with App.tsx. */
export const ROUTE_PAGES = [
  "tournaments",
  "players",
  "club",
  "glossary",
  "privacy",
  "terms",
  "standings",
  "h2h",
  "tv",
  "officiate",
  "umpire",
  "host-tournament",
  "my-matches",
  "settings",
  "join",
];

export function writeRoutePages(distDir) {
  const index = path.join(distDir, "index.html");
  const html = fs.readFileSync(index, "utf-8");
  const written = [];
  for (const route of ROUTE_PAGES) {
    // A folder with the same name would make Pages redirect to "/route/" instead.
    if (fs.existsSync(path.join(distDir, route))) {
      throw new Error(`dist/${route}/ exists; "${route}.html" would be shadowed`);
    }
    const file = path.join(distDir, `${route}.html`);
    fs.writeFileSync(file, html);
    written.push(path.basename(file));
  }
  fs.writeFileSync(path.join(distDir, "404.html"), html);
  return written;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dist = path.resolve(process.argv[2] ?? "dist");
  const written = writeRoutePages(dist);
  console.log(`✓ Wrote 404.html and ${written.length} route pages: ${written.join(", ")}`);
}
