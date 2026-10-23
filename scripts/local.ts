import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertLoopbackPublications,startWithLoopback } from './docker-local';

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
export const DEV_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
export const TEST_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:55332/postgres";

export function assertTestDatabase(url: string) {
  const parsed = new URL(url);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) || parsed.port !== "55332" || parsed.pathname !== "/postgres") throw new Error("Destructive test operations require LifeHint's isolated local test database on port 55332.");
}

function cliPath() {
  const packagePath = require.resolve("supabase/package.json");
  const packageRequire = createRequire(packagePath);
  const platform = process.platform === "win32" ? "windows" : process.platform;
  const binaryPackage = packageRequire.resolve(`@supabase/cli-${platform}-${process.arch}/package.json`);
  return join(dirname(binaryPackage), "bin", process.platform === "win32" ? "supabase.exe" : "supabase");
}

function run(command: string, args: string[], cwd = root) {
  try { return execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 20 * 1024 * 1024, windowsHide: true }); }
  catch (error) {
    const failure = error as { status?: number; stderr?: Buffer | string };
    const safe = String(failure.stderr ?? "").split(/\r?\n/).filter(line => !/eyJ|sb_secret_|sb_publishable_|sk-|password|service.role|anon.key|DATABASE_URL|API_KEY|postgresql:/i.test(line)).slice(-8).join("\n");
    throw new Error(`${command === "docker" ? "Docker" : "Supabase"} command failed (${failure.status ?? "unknown"}). ${safe}`);
  }
}

function ensureNetwork(name: string) {
  let existing = "";
  try { existing = execFileSync("docker", ["network", "inspect", name, "--format", "{{json .Options}}"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true }); } catch { /* a missing project network is created below */ }
  if (existing) {
    const options = JSON.parse(existing) as Record<string, string>;
    if (options["com.docker.network.bridge.host_binding_ipv4"] !== "127.0.0.1") throw new Error(`Refusing network ${name}: host ports must bind to 127.0.0.1.`);
  } else run("docker", ["network", "create", "--driver", "bridge", "--opt", "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", "--label", `com.lifehint.project=${name}`, name]);
}

function updateEnv(values: Record<string, string>) {
  const path = join(root, ".env.local");
  let content = existsSync(path) ? readFileSync(path, "utf8") : "# LifeHint local configuration. Never commit.\n";
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const pattern = new RegExp(`^${key}=.*$`, "m");
    content = pattern.test(content) ? content.replace(pattern, () => line) : `${content.trimEnd()}\n${line}\n`;
  }
  writeFileSync(path, content, { mode: 0o600 });
}

export async function setupLocal(test = false) {
  process.chdir(root);
  const configPath = join(root, "supabase", "config.toml");
  const config = readFileSync(configPath, "utf8");
  if (!/^project_id = "lifehint-local"/m.test(config) || !/^port = 55322$/m.test(config)) throw new Error("Refusing an unexpected local Supabase configuration.");
  run("docker", ["version", "--format", "{{.Server.Version}}"]);
  const network = test ? "lifehint-test" : "lifehint-local";
  ensureNetwork(network);
  let workdir = root;
  if (test) {
    workdir = join(root, ".local", "test-stack");
    mkdirSync(join(workdir, "supabase", "migrations"), { recursive: true });
    const testConfig = config.replace('project_id = "lifehint-local"', 'project_id = "lifehint-test"').replace(/5532(\d)/g, "5533$1").replace('enabled = true\n# Port to use for the web interface', 'enabled = false\n# Port to use for the web interface');
    writeFileSync(join(workdir, "supabase", "config.toml"), testConfig);
    // Copy migrations, never private data or environment files, into the isolated stack.
    const { readdirSync, copyFileSync, cpSync } = require("node:fs") as typeof import("node:fs");
    for (const file of readdirSync(join(root, "supabase", "migrations"))) if (file.endsWith(".sql")) copyFileSync(join(root, "supabase", "migrations", file), join(workdir, "supabase", "migrations", file));
    cpSync(join(root, "supabase", "templates"), join(workdir, "supabase", "templates"), { recursive: true });
  }
  const cli = cliPath();
  const args = ["--workdir", workdir];
  console.log(`Starting isolated ${network} backend (this can download Docker images on first use)…`);
  await startWithLoopback(cli, [...args, "start", "--network-id", network, "--exclude", "realtime,imgproxy,edge-runtime,logflare,vector,supavisor"],network,root);
  assertLoopbackPublications(network);
  console.log("Applying missing local migrations without resetting stored data…");
  run(cli, [...args, "db", "push", "--local", "--yes"]);
  const output = run(cli, [...args, "status", "--output", "json"]);
  const status = JSON.parse(output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1)) as Record<string, string>;
  const apiUrl = status.API_URL ?? status.api_url ?? `http://127.0.0.1:${test ? "55331" : "55321"}`;
  const publishable = status.PUBLISHABLE_KEY ?? status.ANON_KEY ?? status.publishable_key ?? status.anon_key;
  const service = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY ?? status.secret_key ?? status.service_role_key;
  if (!publishable || !service) throw new Error("Supabase started but expected local auth keys were not returned. No keys were printed.");
  if (test) {
    assertTestDatabase(TEST_DATABASE_URL);
    mkdirSync(join(root, ".local"), { recursive: true });
    writeFileSync(join(root, ".local", "test-env.json"), JSON.stringify({ databaseUrl: TEST_DATABASE_URL, apiUrl, publishableKey: publishable, serviceKey: service }), { mode: 0o600 });
  } else updateEnv({ DATABASE_URL: DEV_DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL: apiUrl, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable, NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY ?? publishable, SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY ?? service, TEST_DATABASE_URL, OPENAI_MONTHLY_LIMIT_USD: "10" });
  console.log(`${network} ready. Local credentials saved privately; no secret values were printed.`);
}

async function main() {
  const action = process.argv[2];
  if (action === "setup") await setupLocal(false);
  else if (action === "setup-test") await setupLocal(true);
  else if (action === "stop") { run(cliPath(), ["--workdir", root, "stop", "--project-id", "lifehint-local"]); console.log("LifeHint stopped with data preserved. Other projects were not touched."); }
  else if (action === "types") { const result = run(cliPath(), ["--workdir", root, "gen", "types", "--local", "--lang", "typescript"]); mkdirSync(join(root, "src", "types"), { recursive: true }); writeFileSync(join(root, "src", "types", "database.ts"), result); console.log("Local database types generated."); }
  else throw new Error("Use setup, setup-test, stop or types.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { main().catch(error=>{ console.error(error instanceof Error ? error.message : "Local setup failed."); process.exitCode = 1; }); }
