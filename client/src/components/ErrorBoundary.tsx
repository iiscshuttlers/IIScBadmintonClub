import { cn } from "@/lib/utils";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, ReactNode } from "react";
import { isChunkLoadError, reloadForNewBuild } from "@/lib/chunkRecovery";

interface Props {
  children: ReactNode;
  /** Optional custom fallback. If omitted the full-screen error UI is shown. */
  fallback?: ReactNode;
  /**
   * When this value changes, a shown error is cleared and the children render
   * again (App passes the route, so another screen works after one crashed).
   */
  resetKey?: unknown;
}

interface State {
  hasError: boolean;
  error: Error | null;
  /** A stale-deploy error that is being fixed by a reload: show a spinner. */
  reloading: boolean;
}

/**
 * Catches render errors below it. Errors are reported to Sentry by the root's
 * onCaughtError handler (main.tsx), so this only decides what the user sees.
 */
class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, reloading: false };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error) {
    // A newer deploy renamed this chunk: reload once to get it. If we only
    // just reloaded, show the error (with a Reload button) instead of looping.
    if (isChunkLoadError(error) && reloadForNewBuild()) this.setState({ reloading: true });
  }

  componentDidUpdate(prev: Props) {
    if (this.state.hasError && prev.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null, reloading: false });
    }
  }

  render() {
    if (this.state.reloading) {
      return (
        <div className="flex items-center justify-center min-h-[50vh]" role="status" aria-label="Loading the latest version">
          <div className="w-8 h-8 rounded-full border-4 border-primary border-t-transparent animate-spin" />
        </div>
      );
    }
    if (this.state.hasError) {
      if (this.props.fallback) return <>{this.props.fallback}</>;
      return (
        <div className="flex items-center justify-center min-h-[50vh] p-6 bg-background">
          <div className="flex flex-col items-center text-center w-full max-w-md p-6">
            <AlertTriangle size={48} className="text-destructive mb-6 flex-shrink-0" aria-hidden />
            <h2 className="text-xl font-bold mb-2">This part of the page couldn't load</h2>
            <p className="text-sm text-muted-foreground mb-6">
              Reloading usually fixes it. The problem has been reported.
            </p>
            {import.meta.env.DEV && this.state.error?.stack && (
              <pre className="p-4 w-full rounded bg-muted overflow-auto mb-6 text-left text-xs text-muted-foreground whitespace-break-spaces">
                {this.state.error.stack}
              </pre>
            )}
            <button
              onClick={() => window.location.reload()}
              className={cn(
                "flex items-center gap-2 px-4 min-h-[44px] rounded-lg",
                "bg-primary text-primary-foreground",
                "hover:opacity-90 cursor-pointer",
              )}
            >
              <RotateCcw size={16} aria-hidden />
              Reload page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
