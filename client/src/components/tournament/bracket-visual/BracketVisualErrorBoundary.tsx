import React from "react";

export class BracketVisualErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-4 bg-danger/20 text-danger font-mono text-xs whitespace-pre-wrap">
          BracketVisual Crash: {this.state.error?.message}
          <br />
          {this.state.error?.stack}
        </div>
      );
    }
    return this.props.children;
  }
}
