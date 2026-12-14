#!/usr/bin/env node
/**
 * Fails when client code formats or slices dates outside client/src/lib/dates.ts.
 *
 * Every date and time in the app is shown in IST (Asia/Kolkata) whatever the
 * device's time zone or language, and every date an admin types is read as
 * IST. lib/dates.ts does that in one place; ad-hoc formatting drifts back to
 * the device zone ("05:30 am" on every date-only notice) or to UTC ("today"
 * is yesterday between 00:00 and 05:30 IST).
 *
 * Blocked in client/src (ts, tsx), outside lib/dates.ts and test files:
 *   - .toLocaleString( / .toLocaleDateString( / .toLocaleTimeString(
 *       → formatDate / formatTime / formatDateTime (dates), formatNumber (numbers, lib/utils)
 *   - Intl.DateTimeFormat                → lib/dates.ts formatters / istParts
 *   - toISOString().slice(0, 10) / .substring(0, 10) / .split("T")[0]
 *       → todayIST() / istDayKey() / fileDateStamp()
 *   - toISOString().slice(0, 16)         → toDateTimeInputValue()
 *   - .toDateString()                    → istDayKey()
 *   - date-fns format()                  → lib/dates.ts formatters
 *
 * A line may opt out with a trailing comment explaining why, e.g.
 *   const label = d.toLocaleDateString(); // date-ok: react-day-picker aria label
 *
 * Usage: node scripts/check-dates.mjs [--list] [--json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "client", "src");
const EXEMPT_FILES = new Set(["client/src/lib/dates.ts"]);

const RULES = [
  { id: "toLocale-string", re: /\.toLocale(?:Date|Time)?String\s*\(/g },
  { id: "intl-date-time-format", re: /\bIntl\s*\.\s*DateTimeFormat\b/g },
  {
    id: "iso-day-slice",
    re: /toISOString\(\)\s*(?:\.\s*(?:slice|substring|substr)\(\s*0\s*,\s*10\s*\)|\.\s*split\(\s*["'`]T["'`]\s*\)\s*\[\s*0\s*\])/g,
  },
  { id: "iso-minute-slice", re: /toISOString\(\)\s*\.\s*(?:slice|substring|substr)\(\s*0\s*,\s*16\s*\)/g },
  { id: "toDateString", re: /\.toDateString\s*\(/g },
  { id: "date-fns-format", re: /import\s*\{[^}]*\bformat\b[^}]*\}\s*from\s*["']date-fns/g },
];

const OK_COMMENT = /date-ok:\s*\S/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

function stripComments(line, inBlock) {
  // remove // and /* */ comments so prose about dates does not count
  let out = "";
  let i = 0;
  let block = inBlock;
  let quote = null;
  while (i < line.length) {
    const c = line[i];
    const n = line[i + 1];
    if (block) {
      if (c === "*" && n === "/") { block = false; i += 2; continue; }
      i++; continue;
    }
    if (quote) {
      out += c;
      if (c === "\\") { out += n ?? ""; i += 2; continue; }
      if (c === quote) quote = null;
      i++; continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; out += c; i++; continue; }
    if (c === "/" && n === "/") break;
    if (c === "/" && n === "*") { block = true; i += 2; continue; }
    out += c; i++;
  }
  return { code: out, inBlock: block };
}

const findings = [];
for (const file of walk(SRC)) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  if (EXEMPT_FILES.has(rel)) continue;
  if (/\.test\.(tsx?)$/.test(rel)) continue;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  let inBlock = false;
  lines.forEach((line, idx) => {
    const { code, inBlock: nb } = stripComments(line, inBlock);
    inBlock = nb;
    if (OK_COMMENT.test(line)) return;
    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(code))) {
        findings.push({ file: rel, line: idx + 1, rule: rule.id, match: m[0], text: line.trim().slice(0, 160) });
      }
    }
  });
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(findings, null, 1));
} else if (findings.length) {
  const byRule = {};
  for (const f of findings) byRule[f.rule] = (byRule[f.rule] || 0) + 1;
  const files = new Set(findings.map((f) => f.file));
  if (process.argv.includes("--list") || findings.length <= 60) {
    for (const f of findings) console.log(`${f.file}:${f.line}  [${f.rule}] ${f.match}   ${f.text}`);
  }
  console.error(`\n✖ ${findings.length} date/time formatting uses outside lib/dates.ts in ${files.size} files:`, byRule);
  console.error("  Use client/src/lib/dates.ts (IST) or add `// date-ok: <reason>`.");
} else {
  console.log("✓ All dates and times in client/src go through lib/dates.ts");
}
process.exit(findings.length ? 1 : 0);
