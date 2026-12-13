import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../next.config";

const productionHost = "lifehint.thr.dev";
const testToken = "synthetic-webmcp-origin-trial-token";

async function trialHeader(path: string, host = productionHost, destination = "document") {
  const response = await unstable_getResponseFromNextConfig({
    nextConfig: config,
    url: `https://${host}${path}`,
    headers: { host, "sec-fetch-dest": destination },
  });
  return response.headers.get("Origin-Trial");
}

afterEach(() => vi.unstubAllEnvs());

describe("WebMCP Origin Trial headers", () => {
  it("omits the trial header by default and for a blank token", async () => {
    for (const value of [undefined, "  "]) {
      vi.stubEnv("LIFEHINT_WEBMCP_ORIGIN_TRIAL_TOKEN", value);
      expect(await trialHeader("/training")).toBeNull();
    }
  });

  it("serves the configured token on production document navigations", async () => {
    vi.stubEnv("LIFEHINT_WEBMCP_ORIGIN_TRIAL_TOKEN", ` ${testToken} `);
    expect(await trialHeader("/training")).toBe(testToken);
    expect(await trialHeader("/today")).toBe(testToken);
  });

  it("omits the token for local, preview and lookalike hostnames", async () => {
    vi.stubEnv("LIFEHINT_WEBMCP_ORIGIN_TRIAL_TOKEN", testToken);
    for (const host of ["localhost", "lifehint.vercel.app", "lifehint.thr.dev.example.test", "lifehint-thr-dev"]) {
      expect(await trialHeader("/training", host)).toBeNull();
    }
  });

  it("omits the token for API routes, static assets and background requests", async () => {
    vi.stubEnv("LIFEHINT_WEBMCP_ORIGIN_TRIAL_TOKEN", testToken);
    for (const path of ["/api/session", "/_next/static/file.js", "/icons/example.svg", "/sw.js", "/manifest.webmanifest"]) {
      expect(await trialHeader(path)).toBeNull();
    }
    expect(await trialHeader("/training", productionHost, "empty")).toBeNull();
  });
});
