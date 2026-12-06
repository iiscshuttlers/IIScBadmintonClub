/**
 * One command for a full ship: checks → database migrations → PR + merge
 * (GitHub Pages deploys from main) → optional Android release and rollout.
 *
 *   node scripts/ship.mjs --title "feat: court QR check-in" [options]
 *
 * Options
 *   --title <text>        PR title (required unless --skip-pr)
 *   --body-file <path>    PR body (default: the commit messages)
 *   --branch <name>       Branch to ship from; created from the current HEAD
 *                         when you are on main (default: ship/<date>-<time>)
 *   --release "<notes>"   Also build and upload an Android release with these
 *                         notes (scripts/release.mjs), then push its tag
 *   --rollout             Roll the new release out to everyone
 *   --fraction <0-1>      Staged rollout instead of --rollout
 *   --include <version>   Also apply this older unrecorded migration (repeatable)
 *   --skip-checks         Skip npm run check + vitest
 *   --skip-migrations     Don't touch the database
 *   --skip-pr             Don't push, open or merge a PR
 *   --dry-run             Do every check and the migration rehearsals, change nothing
 *
 * What it changes, in order (stops at the first failure):
 *   1. npm run check, npx vitest run
 *   2. Migrations in supabase/migrations newer than the newest one production
 *      has recorded (plus any --include): all of them are rehearsed together
 *      inside one BEGIN … ROLLBACK first, then each is applied inside
 *      BEGIN … COMMIT and recorded with `migration repair --status applied`.
 *      Older unrecorded files are listed and left alone. Files are read with CRLF
 *      stripped, so a CRLF working copy can't break the BEGIN/COMMIT handling.
 *      The database goes first so the new website never runs without it.
 *   3. Only what is already staged or committed is shipped: the script never
 *      runs `git add`, so local edits (.codex/config.toml, .mcp.json…) stay out.
 *      Push, open the PR, merge it (merge commit), pull main.
 *   4. release.mjs from main, push the tag it made (release.mjs's
 *      --follow-tags push skips lightweight tags), then play-upload --existing.
 */
import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const SUPABASE = ["--yes", "supabase@3.3.0"];

export function parseArgs(argv) {
  const o = { title: null, bodyFile: null, branch: null, release: null, rollout: false, fraction: null, skipChecks: false, skipMigrations: false, skipPr: false, dryRun: false, include: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    switch (a) {
      case "--title": o.title = next(); break;
      case "--body-file": o.bodyFile = next(); break;
      case "--branch": o.branch = next(); break;
      case "--release": o.release = next(); break;
      case "--include": o.include.push(next()); break;
      case "--rollout": o.rollout = true; break;
      case "--fraction": o.fraction = Number(next()); break;
      case "--skip-checks": o.skipChecks = true; break;
      case "--skip-migrations": o.skipMigrations = true; break;
      case "--skip-pr": o.skipPr = true; break;
      case "--dry-run": o.dryRun = true; break;
      default: throw new Error(`Unknown option ${a}`);
    }
  }
  if (!o.skipPr && !o.title) throw new Error("--title is required (or pass --skip-pr)");
  if (o.fraction !== null && !(o.fraction > 0 && o.fraction < 1)) throw new Error("--fraction must be between 0 and 1");
  if ((o.rollout || o.fraction !== null) && !o.release) throw new Error("--rollout/--fraction need --release");
  return o;
}

/** A migration's SQL without its own BEGIN/COMMIT lines, CRLF stripped. */
export function migrationBody(sql) {
  return sql
    .replace(/\r/g, "")
    .split("\n")
    .filter((line) => !/^\s*(BEGIN|COMMIT)\s*;\s*$/i.test(line))
    .join("\n");
}

/** Release notes with real line breaks; a typed "\n" counts as one too. */
export function releaseNotes(text) {
  return String(text).replace(/\r/g, "").replace(/\\n/g, "\n").trim();
}

/** Upsert of the site_data app_version record from app-version.json's text. */
export function appVersionSql(json) {
  const v = JSON.parse(json);
  const value = JSON.stringify({
    versionCode: v.versionCode,
    versionName: v.versionName,
    changelog: v.changelog,
    downloadUrl: v.downloadUrl,
  });
  if (value.includes("$v$")) throw new Error("app-version.json contains $v$");
  return [
    "INSERT INTO public.site_data (key, value, updated_at)",
    `VALUES ('app_version', $v$${value}$v$::jsonb, now())`,
    "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();",
    "",
  ].join("\n");
}

/** Local migration versions production hasn't recorded, oldest first. */
export function pendingMigrations(localFiles, appliedVersions) {
  const applied = new Set(appliedVersions.map(String));
  return localFiles
    .map((f) => /^(\d{14})_.+\.sql$/.exec(f))
    .filter(Boolean)
    .map((m) => ({ version: m[1], file: m[0] }))
    .filter((m) => !applied.has(m.version))
    .sort((a, b) => a.version.localeCompare(b.version));
}

function step(msg) {
  console.log(`\n▶ ${msg}`);
}

function sh(cmd, opts = {}) {
  console.log(`  $ ${cmd}`);
  return execSync(cmd, { cwd: root, stdio: opts.capture ? ["ignore", "pipe", "inherit"] : "inherit", encoding: "utf8", shell: true });
}

function supabase(args, { capture = false } = {}) {
  const cmd = ["npx", ...SUPABASE, ...args].map((a) => (/[\s"]/.test(a) ? JSON.stringify(a) : a)).join(" ");
  const res = spawnSync(cmd, { cwd: root, encoding: "utf8", shell: true, stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit" });
  if (res.status !== 0) throw new Error(`supabase ${args.join(" ")} failed${capture ? `:\n${res.stderr}` : ""}`);
  return res.stdout ?? "";
}

function runSqlFile(sql, label) {
  const dir = mkdtempSync(join(tmpdir(), "ship-"));
  const file = join(dir, `${label}.sql`);
  writeFileSync(file, sql, "utf8");
  supabase(["db", "query", "--remote", "--yes", "-f", file]);
}

function appliedVersions() {
  const dir = mkdtempSync(join(tmpdir(), "ship-"));
  const file = join(dir, "applied.sql");
  writeFileSync(file, "select version from supabase_migrations.schema_migrations;", "utf8");
  const out = supabase(["db", "query", "--remote", "--read-only", "--agent", "no", "-o", "json", "-f", file], { capture: true });
  const start = out.indexOf("[");
  const rows = JSON.parse(out.slice(start));
  return rows.map((r) => String(r.version));
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const git = (cmd) => sh(`git ${cmd}`, { capture: true }).trim();

  if (!o.skipChecks) {
    step("Checks");
    sh("npm run check");
    sh("npx vitest run");
  }

  if (!o.skipMigrations) {
    step("Database migrations");
    const local = readdirSync(join(root, "supabase", "migrations"));
    const applied = appliedVersions();
    const newest = applied.slice().sort().at(-1) ?? "0";
    // Only files newer than production's newest record: older unrecorded files
    // are history other sessions applied by hand, not this ship's work.
    const unrecorded = pendingMigrations(local, applied);
    const pending = unrecorded.filter((m) => m.version > newest || o.include.includes(m.version));
    const skipped = unrecorded.filter((m) => !pending.includes(m));
    if (skipped.length) {
      console.log(`  Left alone (older than production's newest, ${newest}; pass --include <version> to apply):`);
      for (const m of skipped) console.log(`    ${m.file}`);
    }
    if (!pending.length) console.log("  Nothing to apply.");
    else {
      const bodies = pending.map((m) => migrationBody(readFileSync(join(root, "supabase", "migrations", m.file), "utf8")));
      console.log(`  Rehearsing ${pending.map((m) => m.version).join(", ")} together (rolled back)`);
      runSqlFile(["BEGIN;", ...bodies, "ROLLBACK;", ""].join("\n"), "rehearsal");
      if (!o.dryRun) {
        pending.forEach((m, i) => {
          console.log(`  ${m.file}: applying`);
          runSqlFile(["BEGIN;", bodies[i], "COMMIT;", ""].join("\n"), `${m.version}-apply`);
          supabase(["migration", "repair", "--status", "applied", m.version, "--remote", "--yes"]);
        });
      }
    }
  }

  if (!o.skipPr) {
    step("Pull request");
    let branch = git("rev-parse --abbrev-ref HEAD");
    if (branch === "main") {
      const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);
      branch = o.branch ?? `ship/${stamp}`;
      if (!o.dryRun) git(`switch -c ${branch}`);
    }
    const staged = git("diff --cached --name-only");
    if (staged) {
      if (o.dryRun) console.log(`  Would commit staged files:\n${staged}`);
      else sh(`git commit -m ${JSON.stringify(o.title)} -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`);
    }
    const ahead = o.dryRun ? "?" : git(`rev-list --count origin/main..${branch}`);
    if (!o.dryRun && ahead === "0") throw new Error("Nothing to ship: no commits ahead of origin/main and nothing staged.");
    if (o.dryRun) {
      console.log(`  Would push ${branch}, open "${o.title}" and merge it.`);
    } else {
      sh(`git push -u origin ${branch}`);
      const body = o.bodyFile && existsSync(o.bodyFile) ? `--body-file ${JSON.stringify(o.bodyFile)}` : "--fill-verbose";
      sh(`gh pr create --base main --head ${branch} --title ${JSON.stringify(o.title)} ${body}`);
      sh(`gh pr merge ${branch} --merge --delete-branch`);
      git("switch main");
      sh("git pull --ff-only");
    }
  }

  if (o.release) {
    step("Android release");
    if (o.dryRun) {
      console.log(`  Would run release.mjs with: ${o.release}`);
    } else {
      // No shell: Windows' shell turns the notes' line breaks into a literal
      // "\n", and release.mjs splits the notes on real line breaks.
      console.log("  $ node scripts/release.mjs <notes>");
      const rel = spawnSync(process.execPath, ["scripts/release.mjs", releaseNotes(o.release)], { cwd: root, stdio: "inherit" });
      if (rel.status !== 0) throw new Error("release.mjs failed");
      const code = /versionCode (\d+)/.exec(readFileSync(join(root, "android", "app", "build.gradle"), "utf8"))?.[1];
      const tag = git("tag --points-at HEAD~1").split("\n").concat(git("tag --points-at HEAD").split("\n")).find((t) => t.endsWith(`-build${code}`));
      if (tag) sh(`git push origin ${tag}`);
      else console.warn(`  ⚠ No tag found for build ${code}; push it by hand.`);
      if (o.rollout) {
        sh(`node scripts/play-upload.mjs --existing ${code} --rollout`);
        // Installed apps up to 4.38 read this record before anything else;
        // left stale it hides the new release from them (it sat at 4.18).
        console.log("  Updating the app_version record so older installs are asked to update");
        runSqlFile(appVersionSql(readFileSync(join(root, "client", "public", "data", "app-version.json"), "utf8")), "app-version");
      }
      else if (o.fraction !== null) sh(`node scripts/play-upload.mjs --existing ${code} --fraction ${o.fraction}`);
      else console.log(`  Uploaded as a production draft. Roll out: node scripts/play-upload.mjs --existing ${code} --rollout`);
    }
  }

  step(o.dryRun ? "Dry run finished: nothing was changed." : "Shipped.");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((e) => {
    console.error(`\n✖ ${e.message}`);
    process.exit(1);
  });
}
