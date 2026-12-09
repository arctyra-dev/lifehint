import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "./env";
import { localCertificate } from "./certificates";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
loadLocalEnv(root);
const require = createRequire(import.meta.url);
if (!process.env.DATABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_URL) { console.error("Run pnpm local:setup before starting LifeHint."); process.exit(1); }
const preview = process.argv.includes("--preview");
function webArguments() {
  if (preview) return ["--import", "tsx", "scripts/preview-web.ts"];
  const certificate = localCertificate();
  return [require.resolve("next/dist/bin/next"), "dev", "--webpack", "--hostname", "localhost", "--port", "3008", "--experimental-https", "--experimental-https-key", certificate.key, "--experimental-https-cert", certificate.cert];
}
const web = spawn(process.execPath, webArguments(), {
  cwd: root,
  stdio: "inherit",
  windowsHide: true,
  env: preview ? { ...process.env, NODE_ENV: "production" } : process.env,
});
const worker = process.argv.includes("--web-only") ? null : spawn(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/worker.ts"], { cwd: root, stdio: "inherit", windowsHide: true });
let stopping = false;
function stop(code = 0) { if (stopping) return; stopping = true; web.kill(); worker?.kill(); process.exitCode = code; }
process.on("SIGINT", () => stop()); process.on("SIGTERM", () => stop());
web.on("exit", code => stop(code ?? 1)); worker?.on("exit", code => stop(code ?? 1));
