import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isLoopbackHostname } from "../src/lib/auth-environment";
import { assertTestDatabase } from "./local";

const target = JSON.parse(readFileSync(".local/test-env.json", "utf8")) as { databaseUrl: string; apiUrl: string; publishableKey: string; serviceKey: string };
assertTestDatabase(target.databaseUrl);
const apiUrl = new URL(target.apiUrl);
if (apiUrl.protocol !== "http:" || !isLoopbackHostname(apiUrl.hostname) || apiUrl.port !== "55331") {
  throw new Error("Refusing mismatched LifeHint test API.");
}
// Exercise hosted request guards using the same isolated Auth service.
if (process.env.LIFEHINT_TEST_HOSTED_AUTH === "1") apiUrl.hostname = "localhost.";
const require = createRequire(import.meta.url);
const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--webpack", "--hostname", "localhost", "--port", "3018"], {
  stdio: "inherit", windowsHide: true,
  env: { ...process.env, LIFEHINT_BUILD_DIR: ".next-test", DATABASE_URL: target.databaseUrl, NEXT_PUBLIC_SUPABASE_URL: apiUrl.origin, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: target.publishableKey, SUPABASE_SERVICE_ROLE_KEY: target.serviceKey, LIFEHINT_OWNER_EMAIL: "owner@lifehint.test", OPENAI_API_KEY: "", FROST_CLIENT_ID: "" },
});
process.on("SIGINT", () => child.kill()); process.on("SIGTERM", () => child.kill());
child.on("exit", code => { process.exitCode = code ?? 1; });
