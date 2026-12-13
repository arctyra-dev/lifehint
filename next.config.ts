import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.LIFEHINT_BUILD_DIR ?? ".next",
  devIndicators: false,
  serverExternalPackages: ["postgres", "exceljs", "geo-tz", "ffmpeg-static"],
  outputFileTracingIncludes: { "/api/*": ["./node_modules/geo-tz/data/**/*"] },
  async headers() {
    const webMcpTrialToken = process.env.LIFEHINT_WEBMCP_ORIGIN_TRIAL_TOKEN?.trim();
    return [
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
      { source: "/:path*", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" }, { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(self)" }] },
      ...(webMcpTrialToken ? [{
        source: "/((?!api(?:/|$)|_next(?:/|$)|icons(?:/|$)|fonts(?:/|$)|favicon\\.ico$|sw\\.js$|manifest\\.webmanifest$).*)",
        has: [
          { type: "host" as const, value: "lifehint\\.thr\\.dev" },
          { type: "header" as const, key: "sec-fetch-dest", value: "document" },
        ],
        headers: [{ key: "Origin-Trial", value: webMcpTrialToken }],
      }] : []),
    ];
  }
};
export default config;
