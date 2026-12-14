import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const alerts = vi.hoisted(() => ({ state: "prompt" as string, next: "granted" as string }));

vi.mock("@/lib/pushAlerts", () => ({
  getAlertsState: () => Promise.resolve(alerts.state),
  turnOnAlerts: () => Promise.resolve(alerts.next),
}));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));

import { AlertsNudge } from "@/components/notifications/AlertsNudge";

describe("AlertsNudge", () => {
  beforeEach(() => {
    localStorage.clear();
    alerts.state = "prompt";
    alerts.next = "granted";
  });

  it("offers alerts to a signed-in person who was never asked, and hides once they're on", async () => {
    render(<AlertsNudge context="entry" signedIn text="Get your match times on this device." />);
    const button = await screen.findByRole("button", { name: "Turn on alerts" });
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByTestId("alerts-nudge-entry")).toBeNull());
  });

  it("stays hidden when signed out, already on, or blocked in settings", async () => {
    const { rerender } = render(<AlertsNudge context="entry" signedIn={false} text="x" />);
    expect(screen.queryByTestId("alerts-nudge-entry")).toBeNull();
    for (const state of ["granted", "denied", "unsupported"]) {
      alerts.state = state;
      rerender(<AlertsNudge key={state} context="entry" signedIn text="x" />);
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.queryByTestId("alerts-nudge-entry")).toBeNull();
    }
  });

  it("'Not now' hides it for that context only", async () => {
    const { unmount } = render(<AlertsNudge context="checkin" signedIn text="x" />);
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByTestId("alerts-nudge-checkin")).toBeNull();
    unmount();
    render(<AlertsNudge context="checkin" signedIn text="x" />);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("alerts-nudge-checkin")).toBeNull();
    render(<AlertsNudge context="entry" signedIn text="x" />);
    expect(await screen.findByTestId("alerts-nudge-entry")).toBeTruthy();
  });
});
