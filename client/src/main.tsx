import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./pwa";
import { installNavHistory } from "./lib/navHistory";
import { installAvatarFallback } from "./lib/avatarFallback";
import { installTextSize } from "./lib/textSize";
import { installChunkRecovery, isChunkLoadError } from "./lib/chunkRecovery";
import { initMonitoring, reportReactError } from "./lib/monitoring";

// A tab opened before a deploy asks for chunks that no longer exist: reload
// once into the new build instead of showing an error.
installChunkRecovery();

// Before the router renders, so every history entry knows whether an earlier
// screen of the app sits behind it (Back controls depend on it).
installNavHistory();

// A player photo that fails to load shows initials, never a broken-image icon.
installAvatarFallback();

// The person's text size (Settings → Display), off on TV/venue screens.
installTextSize();

// Dev servers, `vite preview` and e2e runs are served from localhost:<port>.
// The Android app is https://localhost with no port, so it still reports.
const isLocalRun =
  import.meta.env.DEV ||
  (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname) && window.location.port !== "");

// Sentry loads after the first screen (lib/monitoring.ts): its SDK is large
// and nothing on the first paint needs it. Errors before then are queued.
const startMonitoring = () =>
  initMonitoring({
    dsn: import.meta.env.VITE_SENTRY_DSN || "",
    // Local runs used to report as "production" and filled Sentry with
    // hot-reload and half-edited-code errors no user ever saw.
    enabled: !!import.meta.env.VITE_SENTRY_DSN && !isLocalRun,
    environment: isLocalRun ? "development" : "production",
    release: `shuttlers.iisc.com@${import.meta.env.VITE_APP_VERSION_NAME}`,
  });
const idle = (window as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
if (idle) idle.call(window, () => void startMonitoring(), { timeout: 3000 });
else setTimeout(() => void startMonitoring(), 1500);

// The app's error screens catch render errors before Sentry's boundary can
// see them, so report from the root instead. Stale-deploy chunk errors are
// fixed by a reload (lib/chunkRecovery) and would only be noise.
createRoot(document.getElementById("root")!, {
  onCaughtError: (error, errorInfo) => {
    if (!isChunkLoadError(error)) reportReactError(error, errorInfo);
  },
  onUncaughtError: (error, errorInfo) => {
    if (!isChunkLoadError(error)) reportReactError(error, errorInfo);
  },
}).render(<App />);
