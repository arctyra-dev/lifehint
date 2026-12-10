import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { getUser, getClaims, query } = vi.hoisted(() => ({ getUser: vi.fn(), getClaims: vi.fn(), query: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
  headers: async () => new Headers({ host: "lifehint.test" }),
}));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser, getClaims } }) }));
vi.mock("@/server/db", () => ({ getDb: () => query }));
vi.mock("@/components/app-shell", () => ({ AppShell: () => null }));
vi.mock("next/navigation", () => ({ redirect: (destination: string) => { throw new Error(`Redirect to ${destination}`); } }));

import { isLocalSupabase } from "@/lib/auth-environment";
import { allowLocalOwnerBootstrap, getAuthenticatedSession, requireRecentIdentity } from "@/server/auth";
import PrivateLayout from "@/app/(app)/layout";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("private publishing auth", () => {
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
      mfa: { required: false },
    });
    expect(shell.props.initialSession.user).toEqual({ id: user.id, email: user.email });
    expect(shell.props.initialSession).not.toHaveProperty("claims");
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
