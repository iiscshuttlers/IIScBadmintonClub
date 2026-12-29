import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FingerprintSetting } from "./FingerprintSetting";

const bio = vi.hoisted(() => ({
  available: true,
  owner: null as string | null,
  result: "ok",
}));
const session = { user: { id: "me", email: "me@example.test" } };

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ session }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/biometricAuth", () => ({
  BIOMETRIC_ENABLE_ERRORS: { locked: "Too many failed tries." },
  isBiometricAvailable: async () => bio.available,
  isBiometricEnabled: () => bio.owner !== null,
  isBiometricEnabledFor: (u: { id: string }) => bio.owner === u.id,
  getBiometricEmail: () => (bio.owner ? `${bio.owner}@example.test` : null),
  enableBiometricLogin: async () => {
    if (bio.result === "ok") bio.owner = "me";
    return bio.result;
  },
  disableBiometricLogin: async () => {
    bio.owner = null;
  },
}));

describe("FingerprintSetting", () => {
  beforeEach(() => Object.assign(bio, { available: true, owner: null, result: "ok" }));

  it("turns on and off", async () => {
    render(<FingerprintSetting />);
    const sw = await screen.findByRole("switch", { name: "Fingerprint sign-in" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "false"));
  });

  it("stays off when the prompt fails", async () => {
    bio.result = "locked";
    render(<FingerprintSetting />);
    const sw = await screen.findByRole("switch");
    fireEvent.click(sw);
    await waitFor(() => expect(sw).not.toBeDisabled());
    expect(sw).toHaveAttribute("aria-checked", "false");
  });

  it("says whose account it is on for", async () => {
    bio.owner = "other";
    render(<FingerprintSetting />);
    expect(await screen.findByText(/On for other@example.test/)).toBeInTheDocument();
  });

  it("shows nothing without a usable sensor", async () => {
    bio.available = false;
    const { container } = render(<FingerprintSetting />);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });
});
