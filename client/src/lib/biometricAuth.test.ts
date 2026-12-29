import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The real Supabase auth client against a small stand-in auth server that
 * behaves like GoTrue: refresh tokens rotate, and /logout ends the session
 * whatever its scope. The phone's plugin is a fake keystore.
 */
const phone = vi.hoisted(() => ({
  native: true,
  saved: null as null | { username: string; password: string },
  verify: null as null | { code: string },
  verifyOptions: null as null | { maxAttempts?: number },
  saveFails: false,
  hold: null as null | Promise<void>,
}));

// The shared test setup swaps these for stubs; this file is about the real ones.
vi.unmock("@/lib/supabase");
vi.unmock("@supabase/supabase-js");
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => phone.native } }));
vi.mock("@capgo/capacitor-native-biometric", () => ({
  NativeBiometric: {
    isAvailable: async () => ({ isAvailable: true }),
    verifyIdentity: async (o: { maxAttempts?: number }) => {
      phone.verifyOptions = o;
      if (phone.hold) await phone.hold;
      if (phone.verify) throw Object.assign(new Error("prompt"), phone.verify);
    },
    setCredentials: async (c: { username: string; password: string }) => {
      if (phone.saveFails) throw new Error("keystore");
      phone.saved = { username: c.username, password: c.password };
    },
    getCredentials: async () => {
      if (!phone.saved) throw new Error("No credentials found");
      return phone.saved;
    },
    deleteCredentials: async () => {
      phone.saved = null;
    },
  },
}));

const server = {
  tokens: new Map<string, string>(), // refresh token -> email
  logouts: [] as string[],
  down: null as null | "network" | 503,
  n: 0,
};
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function newSession(email: string) {
  const refresh_token = `refresh-${++server.n}-end`;
  server.tokens.set(refresh_token, email);
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: `id-${email}`, email, exp })}.c2ln`,
    refresh_token,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    user: { id: `id-${email}`, email, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "" },
  };
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (server.down === "network") throw new TypeError("Failed to fetch");
  if (server.down) return json({ message: "down" }, server.down);
  const url = new URL(String(input));
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.pathname.endsWith("/logout")) {
    server.logouts.push(url.searchParams.get("scope") ?? "");
    const jwt = new Headers(init?.headers).get("authorization")!.split(" ")[1];
    const { email } = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
    for (const [t, e] of server.tokens) if (e === email) server.tokens.delete(t);
    return new Response(null, { status: 204 });
  }
  if (url.searchParams.get("grant_type") === "password") return json(newSession(body.email));
  if (url.searchParams.get("grant_type") === "refresh_token") {
    const email = server.tokens.get(body.refresh_token);
    if (!email) return json({ code: "refresh_token_not_found", message: "Invalid Refresh Token" }, 400);
    server.tokens.delete(body.refresh_token);
    return json(newSession(email));
  }
  throw new Error(`unexpected ${url}`);
}

/** Fresh modules, as after the page reload that follows a sign-out. */
async function openApp() {
  vi.resetModules();
  const { supabase } = await import("@/lib/supabase");
  return { supabase, bio: await import("@/lib/biometricAuth"), out: await import("@/lib/signOut") };
}
async function signIn(app: Awaited<ReturnType<typeof openApp>>, email: string) {
  const { data, error } = await app.supabase.auth.signInWithPassword({ email, password: "x" });
  if (error) throw error;
  return data.session!;
}

const A = "asha@example.test";
const B = "bala@example.test";

// The first load of the auth client is slow on a busy machine; keep it out of the tests.
beforeAll(async () => {
  await openApp();
}, 60_000);

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://unit.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon");
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.clear();
  Object.assign(phone, { native: true, saved: null, verify: null, verifyOptions: null, saveFails: false, hold: null });
  Object.assign(server, { logouts: [], down: null, n: 0 });
  server.tokens.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fingerprint sign-in", () => {
  it("works again after every sign-out", async () => {
    let app = await openApp();
    const session = await signIn(app, A);
    expect(await app.bio.enableBiometricLogin(session)).toBe("ok");

    for (let round = 0; round < 3; round++) {
      const { data } = await app.supabase.auth.getSession();
      await app.out.signOutOfDevice(data.session!.user);
      expect(server.logouts).toEqual([]);

      app = await openApp();
      expect((await app.supabase.auth.getSession()).data.session).toBeNull();
      expect(await app.bio.biometricSignIn()).toBe("ok");
      expect((await app.supabase.auth.getSession()).data.session?.user.email).toBe(A);
    }
  });

  it("leaves no usable session behind on the phone after signing out", async () => {
    const app = await openApp();
    const session = await signIn(app, A);
    await app.bio.enableBiometricLogin(session);
    localStorage.setItem("iisc_saved_accounts", JSON.stringify([
      { id: session.user.id, name: "Asha", session },
      { id: "id-other", name: "Other", session: { refresh_token: "other" } },
    ]));
    await app.out.signOutOfDevice(session.user);
    const everything = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join("\n");
    expect(everything).toContain("id-other"); // the read itself works
    expect(everything).not.toContain(session.refresh_token);
    expect(everything).not.toContain(session.access_token);
    expect(JSON.parse(localStorage.getItem("iisc_saved_accounts")!).map((a: { id: string }) => a.id)).toEqual(["id-other"]);
  });

  it("signs out on the server when fingerprint is off", async () => {
    const app = await openApp();
    const session = await signIn(app, A);
    await app.out.signOutOfDevice(session.user);
    expect(server.logouts).toEqual(["global"]);
    expect(server.tokens.size).toBe(0);
  });

  it("falls back to a full sign-out when the token can't be saved", async () => {
    const app = await openApp();
    const session = await signIn(app, A);
    await app.bio.enableBiometricLogin(session);
    phone.saveFails = true;
    await app.out.signOutOfDevice(session.user);
    expect(server.logouts).toHaveLength(1);
    expect(app.bio.isBiometricEnabled()).toBe(false);
  });

  it.each(["network", 503] as const)("keeps the enrolment when the server can't be reached (%s)", async (down) => {
    // The client retries a failed refresh for up to 30 s; skip the waiting.
    let app = await openApp();
    await app.bio.enableBiometricLogin(await signIn(app, A));
    await app.out.signOutOfDevice({ id: `id-${A}`, email: A } as never);
    app = await openApp();
    server.down = down;
    vi.useFakeTimers();
    const attempt = app.bio.biometricSignIn();
    for (let s = 0; s < 60; s++) await vi.advanceTimersByTimeAsync(1000);
    expect(await attempt).toBe("offline");
    // The client reuses a failed answer for a minute before asking again.
    await vi.advanceTimersByTimeAsync(61_000);
    vi.useRealTimers();
    server.down = null;
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 130_000);
    expect(await app.bio.biometricSignIn()).toBe("ok");
  });

  it("says so at once when the phone is offline", async () => {
    const app = await openApp();
    await app.bio.enableBiometricLogin(await signIn(app, A));
    phone.verifyOptions = null;
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(await app.bio.biometricSignIn()).toBe("offline");
    expect(phone.verifyOptions).toBeNull();
    expect(app.bio.isBiometricEnabled()).toBe(true);
  });

  it("clears the enrolment only when the server refuses the token", async () => {
    const app = await openApp();
    await app.bio.enableBiometricLogin(await signIn(app, A));
    server.tokens.clear();
    expect(await app.bio.biometricSignIn()).toBe("expired");
    expect(app.bio.isBiometricEnabled()).toBe(false);
    expect(phone.saved).toBeNull();
  });

  it.each([["16", "cancelled"], ["15", "interrupted"], ["4", "locked"], ["2", "locked"], ["3", "unavailable"]])(
    "prompt error %s means %s and keeps the enrolment", async (code, result) => {
      const app = await openApp();
      await app.bio.enableBiometricLogin(await signIn(app, A));
      phone.verify = { code };
      expect(await app.bio.biometricSignIn()).toBe(result);
      expect(app.bio.isBiometricEnabled()).toBe(true);
    });

  it("lets other dialogs wait until the prompt has closed", async () => {
    const app = await openApp();
    const session = await signIn(app, A);
    let release!: () => void;
    phone.hold = new Promise<void>((r) => (release = r));
    const enabling = app.bio.enableBiometricLogin(session);
    let closed = false;
    await vi.waitFor(() => expect(phone.verifyOptions).not.toBeNull());
    const waiting = app.bio.biometricPromptClosed().then(() => (closed = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(closed).toBe(false);
    release();
    await waiting;
    expect(await enabling).toBe("ok");
  });

  it("allows five tries, not the plugin's one", async () => {
    const app = await openApp();
    await app.bio.enableBiometricLogin(await signIn(app, A));
    expect(phone.verifyOptions?.maxAttempts).toBe(5);
  });

  it("keeps the first member's fingerprint when someone else signs in and out", async () => {
    let app = await openApp();
    const a = await signIn(app, A);
    await app.bio.enableBiometricLogin(a);
    await app.out.signOutOfDevice(a.user);

    app = await openApp();
    const b = await signIn(app, B);
    expect(await app.bio.storeRefreshToken(b)).toBe(false);
    expect(app.bio.getBiometricEmail()).toBe(A);
    expect(app.bio.isBiometricEnabledFor(b.user)).toBe(false);
    await app.out.signOutOfDevice(b.user);
    expect(server.logouts).toEqual(["local"]);

    app = await openApp();
    expect(await app.bio.biometricSignIn()).toBe("ok");
    expect((await app.supabase.auth.getSession()).data.session?.user.email).toBe(A);
  });

  it("recognises phones enrolled before the user id was stored", async () => {
    const app = await openApp();
    const a = await signIn(app, A);
    await app.bio.enableBiometricLogin(a);
    localStorage.removeItem("iisc_biometric_user");
    expect(app.bio.isBiometricEnabledFor(a.user)).toBe(true);
    expect(app.bio.isBiometricEnabledFor({ id: "id-b", email: B })).toBe(false);
  });

  it("does nothing on the website", async () => {
    phone.native = false;
    const app = await openApp();
    const a = await signIn(app, A);
    expect(await app.bio.enableBiometricLogin(a)).toBe("unavailable");
    expect(await app.bio.isBiometricAvailable()).toBe(false);
    expect(phone.saved).toBeNull();
  });
});
