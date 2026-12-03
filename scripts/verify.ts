import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { setupLocal, TEST_DATABASE_URL } from "./local";
import { seedDemo } from "./seed-demo";

function check(label: string, entry: string, args: string[] = []) {
  console.log(`Checking ${label}…`);
  const result = spawnSync(process.execPath, [resolve("node_modules", entry), ...args], {
    stdio: "inherit", windowsHide: true,
    env: {
      ...process.env,
      DATABASE_URL: TEST_DATABASE_URL,
      LIFEHINT_TEST_DATABASE_URL: TEST_DATABASE_URL,
      FROST_CLIENT_ID: "",
      OPENAI_API_KEY: "",
      MAPBOX_ACCESS_TOKEN: "",
    },
  });
  if (result.error || result.status !== 0) throw new Error(`${label} failed.`);
}
async function main() {
  await setupLocal(true);
  await seedDemo(true);
  check("lint", "eslint/bin/eslint.js", ["."]);
  check("route types", "next/dist/bin/next", ["typegen"]);
  check("types", "typescript/bin/tsc", ["--noEmit"]);
  check("unit and isolated database tests", "vitest/vitest.mjs", ["run"]);
  check("browser flows", "@playwright/test/cli.js", ["test"]);
  check("production build", "next/dist/bin/next", ["build"]);
  console.log("Local verification passed. Live provider acceptance is recorded separately.");
}
main().catch(error => { console.error(error instanceof Error ? error.message : "Verification failed."); process.exitCode = 1; });
