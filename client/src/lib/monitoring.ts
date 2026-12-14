import type { ErrorInfo } from "react";

/**
 * Error reporting (Sentry), loaded after the first screen instead of with it.
 *
 * Sentry's SDK is ~165 kB; loading it up front delayed every first visit.
 * Calls made before it has loaded wait in a short queue and are sent once
 * initMonitoring() finishes. Use these helpers instead of importing
 * @sentry/react directly, so nothing pulls the SDK back into startup.
 */

type SentryReact = typeof import("@sentry/react");
type Severity = "fatal" | "error" | "warning" | "log" | "info" | "debug";
type Queued =
  | { kind: "exception"; error: unknown; context?: Record<string, unknown> }
  | { kind: "message"; message: string; level: Severity }
  | { kind: "react"; error: unknown; info: ErrorInfo };

const MAX_QUEUE = 30;
let sentry: SentryReact | null = null;
let reactHandler: ((error: unknown, info: ErrorInfo) => unknown) | null = null;
let starting: Promise<void> | null = null;
const queue: Queued[] = [];

function enqueue(item: Queued) {
  if (queue.length < MAX_QUEUE) queue.push(item);
}

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  if (sentry) sentry.captureException(error, context as never);
  else enqueue({ kind: "exception", error, context });
}

export function captureMessage(message: string, level: Severity = "error"): void {
  if (sentry) sentry.captureMessage(message, level);
  else enqueue({ kind: "message", message, level });
}

/** For React's root onCaughtError / onUncaughtError. */
export function reportReactError(error: unknown, info: ErrorInfo): void {
  if (reactHandler) reactHandler(error, info);
  else enqueue({ kind: "react", error, info });
}

function flush() {
  for (const item of queue.splice(0)) {
    if (item.kind === "exception") captureException(item.error, item.context);
    else if (item.kind === "message") captureMessage(item.message, item.level);
    else reportReactError(item.error, item.info);
  }
}

export interface MonitoringOptions {
  dsn: string;
  enabled: boolean;
  environment: string;
  release: string;
}

/** Loads and starts Sentry once; safe to call more than once. */
export function initMonitoring(options: MonitoringOptions): Promise<void> {
  if (starting) return starting;
  starting = (async () => {
    try {
      const [capacitor, react] = await Promise.all([import("@sentry/capacitor"), import("@sentry/react")]);
      capacitor.init(
        {
          dsn: options.dsn,
          enabled: options.enabled,
          environment: options.environment,
          release: options.release,
          integrations: [react.browserTracingIntegration()],
          tracesSampleRate: 1.0,
        },
        react.init as never,
      );
      sentry = react;
      reactHandler = react.reactErrorHandler();
      flush();
    } catch (err) {
      // Reporting must never break the app (blocked by an ad blocker, offline…).
      console.warn("Error reporting could not start", err);
    }
  })();
  return starting;
}
