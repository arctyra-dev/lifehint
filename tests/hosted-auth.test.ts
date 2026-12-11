import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { getUser, getClaims, query, requestHeaders } = vi.hoisted(() => ({
  getUser: vi.fn(), getClaims: vi.fn(), query: vi.fn(), requestHeaders: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
  headers: requestHeaders,
}));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser, getClaims } }) }));
vi.mock("@/server/db", () => ({ getDb: () => query }));
vi.mock("@/components/app-shell", () => ({ AppShell: () => null }));
vi.mock("next/navigation", () => ({ redirect: (destination: string) => { throw new Error(`Redirect to ${destination}`); } }));

import { isLocalSupabase } from "@/lib/auth-environment";
import { allowLocalOwnerBootstrap, getAuthenticatedSession, requireRecentIdentity, sessionView, webMcpAvailable } from "@/server/auth";
import { browserAgentActor } from "@/server/agent-tools";
import PrivateLayout from "@/app/(app)/layout";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("private publishing auth", () => {
  it("offers WebMCP on the production hostname and loopback only", async () => {
    for (const host of ["lifehint.thr.dev", "localhost", "127.0.0.1", "[::1]"]) {
      expect(webMcpAvailable(host)).toBe(true);
    }
    for (const host of ["thr.dev", "lifehint.vercel.app", "lifehint.thr.dev.example.test", "localhost.example.test", ""]) {
      expect(webMcpAvailable(host)).toBe(false);
    }
    expect((await sessionView(null, "lifehint.thr.dev")).capabilities).not.toHaveProperty("webmcp");
  });

  it("recognizes loopback Supabase without trusting a hostname suffix", () => {
    expect(isLocalSupabase("http://127.0.0.1:55321")).toBe(true);
    expect(isLocalSupabase("http://[::1]:55321")).toBe(true);
    expect(isLocalSupabase("https://localhost.example.test")).toBe(false);
    expect(isLocalSupabase("https://example.supabase.co")).toBe(false);
    expect(isLocalSupabase(undefined)).toBe(false);
  });

  it("only grants automatic profile creation to the configured local owner", () => {
    vi.stubEnv("LIFEHINT_OWNER_EMAIL", " owner@lifehint.test ");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    expect(allowLocalOwnerBootstrap("owner@lifehint.test")).toBe(false);

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
    expect(allowLocalOwnerBootstrap("OWNER@lifehint.test")).toBe(true);
    expect(allowLocalOwnerBootstrap("other@lifehint.test")).toBe(false);
  });

  it("accepts either provisioned user with email OTP and keeps their profile identities distinct", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "synthetic-key");
    const now = Date.now();
    const claims = { session_id: "synthetic-session", aal: "aal1", amr: [{ method: "otp", timestamp: Math.floor(now / 1000) }] };
    getClaims.mockResolvedValue({ data: { claims } });

    for (const id of ["synthetic-owner", "synthetic-second-user"]) {
      getUser.mockResolvedValueOnce({ data: { user: { id, email: `${id}@lifehint.test` } } });
      query.mockResolvedValueOnce([{ id: claims.session_id }]).mockResolvedValueOnce([{ user_id: id }]).mockResolvedValueOnce([]);
      const session = await getAuthenticatedSession();
      expect(session?.profile).toMatchObject({ userId: id, mfaEnabled: false });
      if (!session) throw new Error("Expected verified session");
      expect(() => requireRecentIdentity(session, now)).not.toThrow();
    }
  });

  it("rejects a hosted Auth user without a LifeHint profile, including the configured owner", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "synthetic-key");
    vi.stubEnv("LIFEHINT_OWNER_EMAIL", "owner@lifehint.test");
    getUser.mockResolvedValue({ data: { user: { id: "synthetic-owner", email: "owner@lifehint.test" } } });
    getClaims.mockResolvedValue({ data: { claims: { session_id: "synthetic-session" } } });
    query.mockResolvedValueOnce([{ id: "synthetic-session" }]).mockResolvedValueOnce([]);

    await expect(getAuthenticatedSession()).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("redirects an anonymous hosted page request before loading private data", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "synthetic-key");
    getUser.mockResolvedValue({ data: { user: null } });

    await expect(PrivateLayout({ children: null })).rejects.toThrow("Redirect to /login");
    expect(query).not.toHaveBeenCalled();
  });

  it("initializes the hosted app shell with one verified session and a safe view", async () => {
    requestHeaders.mockResolvedValue(new Headers({ host: "lifehint.thr.dev" }));
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "synthetic-key");
    const user = { id: "synthetic-user", email: "synthetic@lifehint.test", app_metadata: { private: "synthetic" } };
    const claims = { session_id: "synthetic-session", aal: "aal2" };
    getUser.mockResolvedValue({ data: { user } });
    getClaims.mockResolvedValue({ data: { claims } });
    query.mockResolvedValueOnce([{ id: claims.session_id }])
      .mockResolvedValueOnce([{ user_id: user.id, time_zone: "Europe/Oslo" }])
      .mockResolvedValueOnce([{ id: "synthetic-factor" }])
      .mockResolvedValueOnce([{ id: "synthetic-factor", friendly_name: "Syntetisk" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const shell = await PrivateLayout({ children: null });

    expect(getUser).toHaveBeenCalledTimes(1);
    expect(getClaims).toHaveBeenCalledTimes(1);
    expect(shell.props.initialSession).toMatchObject({
      user: { id: user.id, email: user.email },
      profile: { userId: user.id, timeZone: "Europe/Oslo", mfaEnabled: true },
      capabilities: { webmcp: true },
      mfa: { required: false },
    });
    expect(shell.props.initialSession.user).toEqual({ id: user.id, email: user.email });
    expect(shell.props.initialSession).not.toHaveProperty("claims");
  });

  it("keeps the production agent endpoints bound to the authenticated session and same origin", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "synthetic-key");
    const userId = "synthetic-user";
    const sessionId = crypto.randomUUID();
    getUser.mockResolvedValue({ data: { user: { id: userId } } });
    getClaims.mockResolvedValue({ data: { claims: { session_id: sessionId, aal: "aal2" } } });
    query.mockResolvedValueOnce([{ id: sessionId }])
      .mockResolvedValueOnce([{ user_id: userId, time_zone: "Europe/Oslo" }])
      .mockResolvedValueOnce([{ id: "synthetic-factor" }]);
    const session = await getAuthenticatedSession();
    if (!session) throw new Error("Expected verified session");
    const connect = (host: string, origin?: string) => browserAgentActor(new Request(
      `https://${host}/api/agent-tools/connect`,
      { method: "POST", headers: origin ? { origin } : {} },
    ), session);

    expect(connect("lifehint.thr.dev", "https://lifehint.thr.dev")).toEqual({
      userId, sessionId, timeZone: "Europe/Oslo",
    });
    expect(() => connect("lifehint.thr.dev", "https://example.test")).toThrow(expect.objectContaining({ code: "ORIGIN_REJECTED" }));
    expect(() => connect("lifehint.thr.dev")).toThrow(expect.objectContaining({ code: "ORIGIN_REJECTED" }));
    expect(() => connect("lifehint.vercel.app", "https://lifehint.vercel.app")).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
  });

  it("redirects a hosted session that still requires MFA before initializing the shell", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "synthetic-key");
    getUser.mockResolvedValue({ data: { user: { id: "synthetic-user" } } });
    getClaims.mockResolvedValue({ data: { claims: { session_id: "synthetic-session", aal: "aal1" } } });
    query.mockResolvedValueOnce([{ id: "synthetic-session" }])
      .mockResolvedValueOnce([{ user_id: "synthetic-user" }])
      .mockResolvedValueOnce([{ id: "synthetic-factor" }]);

    await expect(PrivateLayout({ children: null })).rejects.toThrow("Redirect to /login");
    expect(query).toHaveBeenCalledTimes(3);
  });
});
