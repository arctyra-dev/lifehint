import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.LIFEHINT_BUILD_DIR ?? ".next",
  devIndicators: false,
  serverExternalPackages: ["postgres", "exceljs", "geo-tz", "ffmpeg-static"],
  outputFileTracingIncludes: { "/api/*": ["./node_modules/geo-tz/data/**/*"] },
  async headers() {
    return [
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
      { source: "/:path*", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" }, { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(self)" }] }
    ];
  }
};
export default config;
