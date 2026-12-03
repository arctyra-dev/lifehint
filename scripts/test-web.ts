import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { assertTestDatabase } from "./local";

const target = JSON.parse(readFileSync(".local/test-env.json", "utf8")) as { databaseUrl: string; apiUrl: string; publishableKey: string; serviceKey: string };
assertTestDatabase(target.databaseUrl);
if (new URL(target.apiUrl).port !== "55331") throw new Error("Refusing mismatched LifeHint test API.");
const require = createRequire(import.meta.url);
const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--webpack", "--hostname", "localhost", "--port", "3018"], {
  stdio: "inherit", windowsHide: true,
  env: { ...process.env, LIFEHINT_BUILD_DIR: ".next-test", DATABASE_URL: target.databaseUrl, NEXT_PUBLIC_SUPABASE_URL: target.apiUrl, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: target.publishableKey, SUPABASE_SERVICE_ROLE_KEY: target.serviceKey, LIFEHINT_OWNER_EMAIL: "owner@lifehint.test", OPENAI_API_KEY: "", FROST_CLIENT_ID: "" },
});
process.on("SIGINT", () => child.kill()); process.on("SIGTERM", () => child.kill());
child.on("exit", code => { process.exitCode = code ?? 1; });
