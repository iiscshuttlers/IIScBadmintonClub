import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { vitePluginManusRuntime } from "vite-plugin-manus-runtime";

/* ===================== Debug + Storage Plugins (unchanged) ===================== */

const PROJECT_ROOT = import.meta.dirname;
const LOG_DIR = path.join(PROJECT_ROOT, ".manus-logs");
const MAX_LOG_SIZE_BYTES = 1 * 1024 * 1024;
const TRIM_TARGET_BYTES = Math.floor(MAX_LOG_SIZE_BYTES * 0.6);

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function trimLogFile(logPath: string, maxSize: number) {
  try {
    if (!fs.existsSync(logPath) || fs.statSync(logPath).size <= maxSize) return;

    const lines = fs.readFileSync(logPath, "utf-8").split("\n");
    const keptLines: string[] = [];
    let keptBytes = 0;

    for (let i = lines.length - 1; i >= 0; i--) {
      const lineBytes = Buffer.byteLength(`${lines[i]}\n`, "utf-8");
      if (keptBytes + lineBytes > TRIM_TARGET_BYTES) break;
      keptLines.unshift(lines[i]);
      keptBytes += lineBytes;
    }

    fs.writeFileSync(logPath, keptLines.join("\n"), "utf-8");
  } catch {}
}

function writeToLogFile(source: string, entries: unknown[]) {
  if (entries.length === 0) return;
  ensureLogDir();

  const logPath = path.join(LOG_DIR, `${source}.log`);
  const lines = entries.map(
    (entry) => `[${new Date().toISOString()}] ${JSON.stringify(entry)}`,
  );

  fs.appendFileSync(logPath, `${lines.join("\n")}\n`, "utf-8");
  trimLogFile(logPath, MAX_LOG_SIZE_BYTES);
}

function vitePluginManusDebugCollector(): Plugin {
  return {
    name: "manus-debug-collector",
    transformIndexHtml(html) {
      if (process.env.NODE_ENV === "production") return html;
      return {
        html,
        tags: [
          {
            tag: "script",
            attrs: { src: "/__manus__/debug-collector.js", defer: true },
            injectTo: "head",
          },
        ],
      };
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use("/__manus__/debug-collector.js", (_req, res) => {
        res.writeHead(200, { "Content-Type": "application/javascript" });
        res.end("// manus debug collector stub");
      });

      server.middlewares.use("/__manus__/logs", (req, res, next) => {
        if (req.method !== "POST") return next();

        let body = "";
        req.on("data", (chunk) => (body += chunk.toString()));
        req.on("end", () => {
          try {
            const payload = JSON.parse(body);
            if (payload.consoleLogs)
              writeToLogFile("browserConsole", payload.consoleLogs);
            if (payload.networkRequests)
              writeToLogFile("networkRequests", payload.networkRequests);
            if (payload.sessionEvents)
              writeToLogFile("sessionReplay", payload.sessionEvents);

            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: true }));
          } catch {
            res.writeHead(400);
            res.end();
          }
        });
      });
    },
  };
}

function vitePluginStorageProxy(): Plugin {
  return {
    name: "manus-storage-proxy",
    configureServer(server: ViteDevServer) {
      server.middlewares.use("/manus-storage", async (req, res) => {
        const key = req.url?.replace(/^\//, "");
        if (!key) return res.end("Missing key");

        const base = (process.env.BUILT_IN_FORGE_API_URL || "").replace(
          /\/+$/,
          "",
        );
        const apiKey = process.env.BUILT_IN_FORGE_API_KEY;

        if (!base || !apiKey) return res.end("Not configured");

        try {
          const url = new URL("v1/storage/presign/get", base + "/");
          url.searchParams.set("path", key);

          const r = await fetch(url, {
            headers: { Authorization: `Bearer ${apiKey}` },
          });

          const data = await r.json();
          res.writeHead(307, { Location: data.url });
          res.end();
        } catch {
          res.end("Error");
        }
      });
    },
  };
}

/* ===================== VENDOR CHUNKS ===================== */

/**
 * Stable third-party code the app needs at startup, split by package so a
 * release that only changes app code leaves these files cached.
 *
 * Matched by package directory rather than listed as entry points: the
 * object form of manualChunks resolved `react` to its CommonJS proxy, so the
 * real React ended up in the Sentry chunk, react-dom in the UI chunk and
 * react-dom/client (the renderer) inside the app's entry chunk.
 *
 * Only packages the entry already loads statically belong here; a package
 * used only by lazy pages must stay out, or it would be downloaded up front.
 */
const VENDOR_CHUNKS: Record<string, string[]> = {
  vendor: [
    "react",
    "react-dom",
    "scheduler",
    "wouter",
    "regexparam",
    "use-sync-external-store",
    "@capacitor/core",
    "tslib",
  ],
  motion: ["framer-motion", "motion-dom", "motion-utils"],
  icons: ["lucide-react"],
  ui: [
    "@radix-ui",
    "@floating-ui",
    "sonner",
    "tailwind-merge",
    "clsx",
    "class-variance-authority",
  ],
  query: [
    "@tanstack/query-core",
    "@tanstack/react-query",
    "@tanstack/query-persist-client-core",
    "@tanstack/react-query-persist-client",
    "@tanstack/query-sync-storage-persister",
  ],
  supabase: ["@supabase"],
  // Sentry and Firebase are only imported on demand (lib/monitoring.ts,
  // web push). Under Vite 8 a named group for them also captured shared code
  // the first screen needs, which put the whole SDK back into startup, so the
  // bundler splits them on its own.
};

const CHUNK_BY_PACKAGE = new Map<string, string>(
  Object.entries(VENDOR_CHUNKS).flatMap(([chunk, pkgs]) => pkgs.map((p) => [p, chunk] as [string, string])),
);

/** Package name of a module id inside node_modules (pnpm layout included), else null. */
function packageOf(id: string): string | null {
  const normalised = id.split("\\").join("/");
  const marker = "/node_modules/";
  const at = normalised.lastIndexOf(marker);
  if (at === -1) return null;
  const [first, second] = normalised.slice(at + marker.length).split("/");
  return first.startsWith("@") ? `${first}/${second}` : first;
}

function vendorChunk(id: string): string | undefined {
  const pkg = packageOf(id);
  if (!pkg) return undefined;
  // Whole scopes (e.g. every @radix-ui/* package) or an exact package name.
  return CHUNK_BY_PACKAGE.get(pkg) ?? CHUNK_BY_PACKAGE.get(pkg.split("/")[0]);
}

/* ===================== MAIN CONFIG ===================== */
const pkgPath = path.resolve(PROJECT_ROOT, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
// The shipped version lives in app-version.json (scripts/release.mjs bumps it
// with build.gradle); package.json's version is not bumped on release.
const appVersionPath = path.resolve(PROJECT_ROOT, "client/public/data/app-version.json");
const appVersionName: string = JSON.parse(fs.readFileSync(appVersionPath, "utf-8")).versionName ?? pkg.version;
// The release's build number (440 for 4.40), recorded for website installs (services/appInstalls.ts).
const appVersionCode: string = String(JSON.parse(fs.readFileSync(appVersionPath, "utf-8")).versionCode ?? "");
// Changes on every build. The website compares its own id with the deployed
// build-id.json to notice a newer deploy (lib/webUpdate.ts).
const buildId: string = (process.env.GITHUB_SHA ?? "").slice(0, 12) || Date.now().toString(36);

/** Emits build-id.json next to index.html so open tabs can spot a new deploy. */
function buildIdPlugin(): Plugin {
  return {
    name: "iisc-build-id",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "build-id.json", source: JSON.stringify({ buildId }) });
    },
  };
}

export default defineConfig(({ command }) => {
  // 🔥 CRITICAL FIX
  // For Capacitor, we want relative base './'. For github pages we want '/iiscshuttlers/'.
  // Otherwise use '/'
  const isCapacitor = process.env.CAPACITOR === "true";
  const isGithubPages = process.env.GITHUB_PAGES === "true";
  const isDevServer = command === "serve";
  // The Manus helpers only matter inside the Manus editor. Opt in with
  // MANUS_RUNTIME=1; a plain `npm run dev` skips them.
  const useManusRuntime = isDevServer && process.env.MANUS_RUNTIME === "1";
  const basePath = isCapacitor ? "./" : isGithubPages ? "/IIScBadmintonClub/" : "/";
  const manifestIconPath = (name: string) => isGithubPages ? `/IIScBadmintonClub/${name}` : `/${name}`;

  return {
    base: basePath,
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      // Sentry release tag, e.g. shuttlers.iisc.com@4.35 (matches the Play build).
      "import.meta.env.VITE_APP_VERSION_NAME": JSON.stringify(appVersionName),
      "import.meta.env.VITE_APP_VERSION_CODE": JSON.stringify(appVersionCode),
      "import.meta.env.VITE_BUILD_ID": JSON.stringify(buildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      buildIdPlugin(),
      // The Manus runtime is injected inline into index.html: a second
      // React/CSS payload plus an `unload` listener that Chrome blocks with a
      // Permissions-Policy violation. Never ship it, and in dev load it only on
      // request (MANUS_RUNTIME=1) so ordinary local runs stay lean.
      ...(useManusRuntime
        ? [vitePluginManusRuntime(), vitePluginManusDebugCollector(), vitePluginStorageProxy()]
        : []),

      VitePWA({
        selfDestroying: true,
        injectRegister: false,
        manifest: {
          name: "IISc Badminton Club",
          short_name: "IISc Badminton",
          description: "Tournaments, live scores and players of the IISc Badminton Club",
          theme_color: "#0a1020", // Floodlight (default theme) background; the app updates the meta tag per theme
          background_color: "#0a1020",
          display: "fullscreen",
          start_url: isGithubPages ? "/IIScBadmintonClub/" : "/",
          scope: isGithubPages ? "/IIScBadmintonClub/" : "/",
          // gcm_sender_id is required for legacy FCM web push but is not in the ManifestOptions type
          // @ts-expect-error -- valid manifest field, missing from vite-plugin-pwa typings
          gcm_sender_id: "103953800507",
          icons: [
            {
              src: manifestIconPath("icon-192.png"),
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: manifestIconPath("icon-512.png"),
              sizes: "512x512",
              type: "image/png",
            },
          ],
          // Long-press app-icon shortcuts (installed PWA / Android). (#24)
          shortcuts: [
            {
              name: "Live Scores",
              short_name: "Live",
              // Home's "Happening now" (Pulse, the old target, was retired).
              url: isGithubPages ? "/IIScBadmintonClub/" : "/",
              icons: [{ src: manifestIconPath("icon-192.png"), sizes: "192x192", type: "image/png" }],
            },
            {
              name: "Tournaments",
              short_name: "Events",
              url: (isGithubPages ? "/IIScBadmintonClub/" : "/") + "tournaments",
              icons: [{ src: manifestIconPath("icon-192.png"), sizes: "192x192", type: "image/png" }],
            },
            {
              name: "My Matches",
              short_name: "Matches",
              url: (isGithubPages ? "/IIScBadmintonClub/" : "/") + "my-matches",
              icons: [{ src: manifestIconPath("icon-192.png"), sizes: "192x192", type: "image/png" }],
            },
          ],
        },
      }),
    ],

    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "client", "src"),
        "@shared": path.resolve(import.meta.dirname, "shared"),
        "@assets": path.resolve(import.meta.dirname, "attached_assets"),
      },
    },

    envDir: path.resolve(import.meta.dirname),

    root: path.resolve(import.meta.dirname, "client"),

    build: {
      outDir: path.resolve(import.meta.dirname, "dist"),
      emptyOutDir: true,
      rollupOptions: {
        // The biometric plugin (now @capgo/capacitor-native-biometric) used to be listed as `external` while it was
        // uninstalled. It is a real dependency now and is loaded via dynamic
        // import behind a Capacitor.isNativePlatform() guard, so Rollup must be
        // allowed to resolve and chunk it — marking it external would emit a
        // bare import the browser cannot resolve and break the web build.
        output: {
          manualChunks: vendorChunk,
        },
      },
    },

    server: {
      port: 3000,
      host: true,
    },
  };
});
