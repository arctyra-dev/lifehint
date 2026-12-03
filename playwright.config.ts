import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests", testMatch: "**/*.spec.ts", fullyParallel: false, workers: 1,
  timeout: 45000, expect: { timeout: 12000 },
  outputDir: "test-results", reporter: [["list"]],
  use: { baseURL: "http://localhost:3018", trace: "retain-on-failure", launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } },
  webServer: { command: "node --import tsx scripts/test-web.ts", url: "http://localhost:3018/login", reuseExistingServer: process.env.LIFEHINT_REUSE_TEST_SERVER === "1", timeout: 90000 },
});
