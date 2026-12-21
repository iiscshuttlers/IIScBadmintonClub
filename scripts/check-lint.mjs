#!/usr/bin/env node
/**
 * Lint gate (oxlint, rules in .oxlintrc.json) with a committed baseline.
 *
 * The rules catch real React bugs: hooks called conditionally or in callbacks
 * (rules-of-hooks), effects that read stale values (exhaustive-deps),
 * components created during render, plus new `any` types and oxlint's
 * correctness set. The code had findings when the gate landed, so those are
 * counted per file and rule in scripts/lint-baseline.json and grandfathered:
 * a file+rule whose count goes UP fails; counts may only go down.
 *
 *   node scripts/check-lint.mjs                    # check (npm run check / CI)
 *   node scripts/check-lint.mjs --update-baseline  # re-snapshot after a cleanup
 *
 * When you fix old findings, run --update-baseline so the lower count sticks.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = resolve(ROOT, "scripts/lint-baseline.json");
const update = process.argv.includes("--update-baseline");

const bin = resolve(ROOT, "node_modules/oxlint/bin/oxlint");
const run = spawnSync(process.execPath, [bin, "client/src", "-f", "json"], {
  cwd: ROOT,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
let diagnostics;
try {
  const parsed = JSON.parse(run.stdout);
  diagnostics = parsed.diagnostics ?? parsed;
} catch {
  console.error("✗ oxlint did not return JSON:\n" + (run.stderr || run.stdout).slice(0, 2000));
  process.exit(1);
}

const norm = (f) => f.replace(/\\/g, "/").replace(/^\.\//, "");
const key = (d) => `${norm(d.filename)} :: ${d.code}`;
const counts = {};
for (const d of diagnostics) counts[key(d)] = (counts[key(d)] ?? 0) + 1;

if (update) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`✓ Lint baseline written: ${diagnostics.length} known findings in ${Object.keys(sorted).length} file+rule pairs.`);
  process.exit(0);
}

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
const grown = Object.keys(counts).filter((k) => counts[k] > (baseline[k] ?? 0));

if (grown.length) {
  console.error("✗ New lint findings (rules in .oxlintrc.json):\n");
  for (const k of grown) {
    const [file, code] = k.split(" :: ");
    console.error(`  ${file}  ${code}  (${baseline[k] ?? 0} → ${counts[k]})`);
    for (const d of diagnostics.filter((x) => key(x) === k)) {
      const line = d.labels?.[0]?.span?.line;
      console.error(`      ${line ? `line ${line}: ` : ""}${d.message}`);
    }
  }
  console.error("\nFix them. Only if a finding is wrong, silence that line with an");
  console.error("`// oxlint-disable-next-line <rule> -- reason` comment.");
  process.exit(1);
}

const known = Object.values(baseline).reduce((a, b) => a + b, 0);
const shrunk = known - diagnostics.length;
console.log(
  `✓ No new lint findings (${diagnostics.length} known${shrunk > 0 ? `; ${shrunk} fixed — run with --update-baseline to lock that in` : ""}).`,
);
