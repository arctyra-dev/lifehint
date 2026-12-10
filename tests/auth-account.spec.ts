import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import postgres from "postgres";
import { assertTestDatabase } from "../scripts/local";
import type { ClaimedJob } from "../src/server/queue";

// Actual isolated Auth/API/DB acceptance. No mail/code/session or deletion mocks.
test.use({ baseURL: "http://localhost:3018", trace: "off", screenshot: "off", video: "off" });
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";
test.setTimeout(150_000);

interface TestTarget { databaseUrl: string; apiUrl: string; publishableKey: string; serviceKey: string }
interface SyntheticOwner { id: string; email: string; vaultId?: string; messageId?: number; job?: ClaimedJob }
const webOrigin = "http://localhost:3018";
const mailOrigin = "http://127.0.0.1:55334";
const runId = randomUUID();
const prefix = `account-acceptance-${runId}`;
const owners: SyntheticOwner[] = [];
const publicTables = ["profiles", "places", "place_versions", "daily_entries", "entry_revisions", "source_revisions", "factor_logs", "symptom_logs", "stays", "daily_metrics", "sleep_sessions", "activities", "clinical_records", "health_events", "captures", "capture_items", "ai_runs", "raw_records", "insight_snapshots", "weather_snapshots", "weather_links", "import_runs", "provenance", "consent_events"] as const;
const privateTables = ["connections", "jobs", "capture_audio", "request_receipts", "budget_months", "budget_reservations"] as const;
let target: TestTarget;
let db: ReturnType<typeof postgres> | undefined;
let admin: ReturnType<typeof createClient> | undefined;

function assertLocalHttp(value: string, port: string) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.port !== port || url.pathname !== "/") throw new Error("Refusing a non-isolated LifeHint account test endpoint.");
}
async function assertSyntheticOwner(owner: SyntheticOwner) {
  if (!db || !owners.some((created) => created.id === owner.id && created.email === owner.email) || !owner.email.startsWith(`${prefix}-`) || !owner.email.endsWith("@lifehint.test")) throw new Error("The account is not an ephemeral owner created by this test.");
  const [row] = await db`select u.id,u.email,p.is_demo from auth.users u join public.profiles p on p.user_id=u.id where u.id=${owner.id} and u.email=${owner.email}`;
  if (!row || row.is_demo !== true) throw new Error("Refusing operation on a missing or non-synthetic account.");
}

test.beforeAll(async () => {
  target = JSON.parse(readFileSync(".local/test-env.json", "utf8")) as TestTarget;
  assertTestDatabase(target.databaseUrl);
  assertLocalHttp(target.apiUrl, "55331");
  assertLocalHttp(webOrigin, "3018");
  assertLocalHttp(mailOrigin, "55334");
  if (!target.publishableKey || !target.serviceKey) throw new Error("Isolated test Auth credentials are unavailable.");
  const settingsResponse = await fetch(`${target.apiUrl}/auth/v1/settings`, { headers: { apikey: target.publishableKey } });
  if (!settingsResponse.ok) throw new Error("Could not inspect isolated test Auth settings.");
  const settings = await settingsResponse.json() as { disable_signup?: boolean; external?: { email?: boolean } };
  expect(settings.disable_signup).toBe(true);
  expect(settings.external?.email).toBe(true);
  db = postgres(target.databaseUrl, { max: 2, prepare: false, debug: false, onnotice: () => {} });
  admin = createClient(target.apiUrl, target.serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
});

async function createOwner(suffix: "delete" | "preserve") {
  const email = `${prefix}-${suffix}@lifehint.test`;
  const created = await admin!.auth.admin.createUser({ email, email_confirm: true });
  if (created.error || !created.data.user) throw new Error("Could not create the ephemeral synthetic account.");
  const owner: SyntheticOwner = { id: created.data.user.id, email };
  owners.push(owner);
  await db!`insert into public.profiles(user_id,is_demo,display_name,time_zone) values(${owner.id},true,'Syntetisk slettetest','Europe/Oslo')`;
  await assertSyntheticOwner(owner);
  return owner;
}

async function populateOwner(owner: SyntheticOwner) {
  await assertSyntheticOwner(owner);
  await db!.begin(async (tx) => {
    const [guard] = await tx`select user_id from public.profiles where user_id=${owner.id} and is_demo=true for update`;
    if (!guard) throw new Error("Synthetic owner guard failed before fixture setup.");
    const source = { provider: "demo", label: "Uavhengig syntetisk slettetest" };
    const date = "2026-01-03";
    const [place] = await tx`insert into public.places(user_id,name,time_zone) values(${owner.id},'Syntetisk sted uten koordinater','Europe/Oslo') returning id`;
    const [version] = await tx`insert into public.place_versions(user_id,place_id,version,data) values(${owner.id},${place.id},1,${tx.json({ name: "Syntetisk sted uten koordinater" })}) returning id`;
    const [entry] = await tx`insert into public.daily_entries(user_id,date,kind,energy,note,place_id,place_version_id,source) values(${owner.id},${date},'day',3,'Uavhengig syntetisk journal',${place.id},${version.id},${tx.json(source)}) returning id`;
    await tx`insert into public.entry_revisions(user_id,entry_id,revision,request_id,snapshot,prior_snapshot) values(${owner.id},${entry.id},1,${randomUUID()},${tx.json({ date, kind: "day", note: "Uavhengig syntetisk journal", revision: 1 })},null)`;
    await tx`insert into public.factor_logs(user_id,entry_id,code,data) values(${owner.id},${entry.id},'synthetic_factor',${tx.json({ label: "Syntetisk faktor", value: false })})`;
    await tx`insert into public.symptom_logs(user_id,entry_id,code,data) values(${owner.id},${entry.id},'synthetic_symptom',${tx.json({ label: "Syntetisk symptom", severity: null })})`;
    await tx`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner.id},${place.id},${version.id},'2026-01-03T08:00:00Z','2026-01-03T18:00:00Z','day',true)`;
    await tx`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone) values(${owner.id},${date},'synthetic_metric',12,'syntetisk',${tx.json(source)},'demo','account-fixture-metric','Europe/Oslo')`;
    await tx`insert into public.sleep_sessions(user_id,night_date,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner.id},${date},24000,${tx.json(source)},'demo','account-fixture-sleep','Europe/Oslo')`;
    await tx`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner.id},'2026-01-03T12:00:00Z','Syntetisk aktivitet','synthetic',600,${tx.json(source)},'demo','account-fixture-activity','Europe/Oslo')`;
    await tx`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner.id},'goal',${tx.json({ name: "Syntetisk mål", date: null })},'demo','account-fixture-goal')`;
    await tx`insert into public.health_events(user_id,type,title,start_date,source) values(${owner.id},'other','Syntetisk hendelse',${date},${tx.json(source)})`;
    const [capture] = await tx`insert into public.captures(user_id,date,kind,request_id,status,transcript,entry_id) values(${owner.id},${date},'day',${randomUUID()},'needs_clarification','Uavhengig syntetisk transkripsjon',${entry.id}) returning id`;
    await tx`insert into public.capture_items(user_id,capture_id,data) values(${owner.id},${capture.id},${tx.json({ type: "note", status: "draft", value: "Syntetisk utkast" })})`;
    await tx`insert into public.ai_runs(user_id,capture_id,data) values(${owner.id},${capture.id},${tx.json({ synthetic: true, trace: "Syntetisk AI-spor" })})`;
    const [raw] = await tx`insert into public.raw_records(user_id,source_provider,external_id,data) values(${owner.id},'demo','account-fixture-raw',${tx.json({ synthetic: true, version: 1 })}) returning id`;
    // The real audit trigger creates a source revision, not a hand-shaped substitute.
    await tx`update public.raw_records set data=${tx.json({ synthetic: true, version: 2 })} where user_id=${owner.id} and id=${raw.id}`;
    await tx`insert into public.insight_snapshots(user_id,date,data,input_version) values(${owner.id},${date},${tx.json({ synthetic: true })},'synthetic-fixture-v1')`;
    const [weather] = await tx`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version) values(${owner.id},${date},${version.id},${tx.json({ synthetic: true })},'synthetic-weather-v1') returning id`;
    await tx`insert into public.weather_links(user_id,entry_id,weather_snapshot_id) values(${owner.id},${entry.id},${weather.id})`;
    const [importRun] = await tx`insert into public.import_runs(user_id,source_provider,request_id,data) values(${owner.id},'demo',${randomUUID()},${tx.json({ synthetic: true })}) returning id`;
    await tx`insert into public.provenance(user_id,import_run_id,raw_record_id,target_table,target_id,data) values(${owner.id},${importRun.id},${raw.id},'daily_entries',${entry.id},${tx.json({ synthetic: true })})`;
    await tx`insert into public.consent_events(user_id,feature,granted) values(${owner.id},'synthetic-test',false)`;
    const [vault] = await tx`select vault.create_secret(${`nonfunctional-synthetic-sentinel-${randomUUID()}`},${`${prefix}-${owner.id}`},'Ephemeral isolated acceptance fixture; never a provider credential') as id`;
    owner.vaultId = String(vault.id);
    await tx`insert into private.connections(user_id,provider,status,vault_secret_id) values(${owner.id},'garmin','connected',${owner.vaultId})`;
    const leaseToken = randomUUID();
    const [job] = await tx`insert into private.jobs(user_id,kind,status,payload,account_generation,provider,connection_generation,lease_token,lease_until,attempts) values(${owner.id},'synthetic-account-test','running',${tx.json({ synthetic: true })},1,'garmin',1,${leaseToken},now()+interval '5 minutes',1) returning id`;
    const [message] = await tx`select pgmq.send('lifehint_jobs'::text,${tx.json({ jobId: job.id })}::jsonb) as id`;
    owner.messageId = Number(message.id);
    await tx`update private.jobs set message_id=${owner.messageId} where user_id=${owner.id} and id=${job.id}`;
    owner.job = { id: String(job.id), userId: owner.id, kind: "synthetic-account-test", payload: { synthetic: true }, accountGeneration: 1, provider: "garmin", connectionGeneration: 1, leaseToken, messageId: owner.messageId, attempts: 1 };
    await tx`insert into private.capture_audio(user_id,capture_id,bytes,mime_type) values(${owner.id},${capture.id},${Buffer.from("independent synthetic audio storage fixture")},'audio/webm')`;
    await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${owner.id},${randomUUID()},'synthetic-fixture',${tx.json({ synthetic: true })})`;
    await tx`insert into private.budget_months(user_id,month,reserved_usd) values(${owner.id},'2026-01-01',0.1)`;
    await tx`insert into private.budget_reservations(user_id,month,request_id,amount_usd) values(${owner.id},'2026-01-01',${randomUUID()},0.1)`;
  });
}

async function ownerSnapshot(owner: SyntheticOwner) {
  const result: Record<string, { count: number; hash: string }> = {};
  for (const table of [...publicTables.map((name) => `public.${name}`), ...privateTables.map((name) => `private.${name}`)]) {
    const rows = await db!`select * from ${db!(table)} where user_id=${owner.id}`;
    const serialized = rows.map((row) => JSON.stringify(row)).sort().join("\n");
    result[table] = { count: rows.length, hash: createHash("sha256").update(serialized).digest("hex") };
  }
  return result;
}

async function freshMailIds(email: string) {
  if (!owners.some((owner) => owner.email === email)) throw new Error("Mail lookup is restricted to this test's ephemeral identities.");
  const response = await fetch(`${mailOrigin}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
  if (!response.ok) throw new Error("Could not read the isolated synthetic mail inbox.");
  const mailbox = await response.json() as { messages?: { ID?: string }[] };
  return (mailbox.messages ?? []).flatMap((message) => typeof message.ID === "string" ? [message.ID] : []);
}
async function loginWithRealOtp(page: Page, owner: SyntheticOwner) {
  await assertSyntheticOwner(owner);
  const before = new Set(await freshMailIds(owner.email));
  await page.goto("/login");
  await page.getByLabel("E-postadresse", { exact: true }).fill(owner.email);
  const sent = page.waitForResponse((response) => response.url() === `${webOrigin}/api/auth/code` && response.request().method() === "POST");
  await page.getByRole("button", { name: "Send innloggingskode", exact: true }).click();
  expect((await sent).status()).toBe(200);
  let code = "";
  await expect.poll(async () => {
    for (const id of (await freshMailIds(owner.email)).filter((id) => !before.has(id))) {
      const response = await fetch(`${mailOrigin}/api/v1/message/${encodeURIComponent(id)}`);
      if (!response.ok) continue;
      const message = await response.json() as { Text?: string; HTML?: string; To?: { Address?: string }[] };
      if (!message.To?.some((recipient) => recipient.Address?.toLowerCase() === owner.email)) continue;
      const text = [message.Text, message.HTML].filter((value): value is string => typeof value === "string").join("\n").replace(/https?:\/\/[^\s<>"']+/g, " ").replace(/<[^>]*>/g, " ");
      const candidates = [...new Set([...text.matchAll(/(?<!\d)(\d{6})(?!\d)/g)].map((match) => match[1]))];
      if (candidates.length === 1) { code = candidates[0]; return true; }
    }
    return false;
  }, { timeout: 45_000, intervals: [250, 500, 1000], message: "An actual fresh OTP must be delivered to the ephemeral synthetic account." }).toBe(true);
  try { await page.getByLabel("Engangskode", { exact: true }).fill(code); }
  catch { throw new Error("The OTP field could not be filled; its code is omitted."); }
  code = "";
  const verified = page.waitForResponse((response) => response.url() === `${webOrigin}/api/auth/verify` && response.request().method() === "POST");
  await page.getByRole("button", { name: "Logg inn", exact: true }).click();
  expect((await verified).status()).toBe(200);
  await expect(page).toHaveURL(/\/today$/);
}

async function rejectLateWorker(job: ClaimedJob) {
  // Exercise the actual persisted-job guard in a separate server-conditioned Node
  // process. It receives only this trusted job in stdin and never contacts providers.
  const script = `const fs=require('node:fs');(async()=>{const target=JSON.parse(fs.readFileSync('.local/test-env.json','utf8'));require('./scripts/local.ts').assertTestDatabase(target.databaseUrl);process.env.DATABASE_URL=target.databaseUrl;const job=JSON.parse(fs.readFileSync(0,'utf8'));const {getDb}=require('./src/server/db.ts');const {withActiveJob,completeJob}=require('./src/server/queue.ts');let callbackRan=false;let guard=false,completion=false;try{await withActiveJob(job,async()=>{callbackRan=true;});}catch(error){guard=error.code==='JOB_CANCELLED';}try{await completeJob(job);}catch(error){completion=error.code==='JOB_CANCELLED';}finally{await getDb().end({timeout:5});}if(!guard||!completion||callbackRan)process.exitCode=1;else process.stdout.write('LATE_JOB_REJECTED');})().catch(()=>{process.exitCode=1;});`;
  const result = await new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ["--conditions=react-server", "--import", "tsx", "-e", script], { cwd: process.cwd(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr.resume();
    const timer = setTimeout(() => { child.kill(); reject(new Error("The isolated late-job check timed out.")); }, 20_000);
    child.once("error", () => { clearTimeout(timer); reject(new Error("Could not launch the isolated late-job check.")); });
    child.once("exit", (code) => { clearTimeout(timer); resolve({ code, output }); });
    child.stdin.end(JSON.stringify(job));
  });
  expect(result.code, "The actual worker guard must reject the deleted owner's claimed job.").toBe(0);
  expect(result.output).toBe("LATE_JOB_REJECTED");
}

test.afterAll(async () => {
  try {
    for (const owner of owners) {
      // Cleanup is limited to exact IDs/emails created in this process. A missing
      // profile is possible after the real API deletion; an existing one must be demo.
      const [user] = await db!`select u.email,p.is_demo from auth.users u left join public.profiles p on p.user_id=u.id where u.id=${owner.id}`;
      if (user && (user.email !== owner.email || !owner.email.startsWith(`${prefix}-`) || (user.is_demo !== null && user.is_demo !== true))) throw new Error("Refusing cleanup of an untrusted account.");
      await db!.begin(async (tx) => {
        if (owner.vaultId) await tx`delete from vault.secrets where id=${owner.vaultId} and name=${`${prefix}-${owner.id}`}`;
        if (owner.messageId && owner.job) await tx`delete from pgmq.q_lifehint_jobs where msg_id=${owner.messageId} and message->>'jobId'=${owner.job.id}`;
        if (user) {
          await tx`delete from auth.sessions where user_id=${owner.id}`;
          await tx`delete from public.profiles where user_id=${owner.id} and is_demo=true`;
        }
      });
      if (user) { const result = await admin!.auth.admin.deleteUser(owner.id); if (result.error) throw new Error("Could not remove the ephemeral synthetic Auth fixture."); }
    }
  } finally { await db?.end({ timeout: 5 }); }
});

test("Dine data exports owned data, deletes the confirmed account, and signs out another owner", async ({ page }) => {
  const victim = await createOwner("delete");
  const survivor = await createOwner("preserve");
  await populateOwner(victim);
  await populateOwner(survivor);
  const survivorBefore = await ownerSnapshot(survivor);
  const victimBefore = await ownerSnapshot(victim);
  expect(Object.values(victimBefore).every((table) => table.count > 0), "Each asserted domain must be populated before deletion.").toBe(true);
  expect(Object.values(survivorBefore).every((table) => table.count > 0)).toBe(true);
  await loginWithRealOtp(page, victim);
  const [active] = await db!`select count(*)::int as count from auth.sessions where user_id=${victim.id}`;
  expect(active.count).toBeGreaterThan(0);
  expect((await page.request.get("/api/dashboard")).status()).toBe(200);
  await assertSyntheticOwner(victim);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Dine data", exact: true }).click();
  const exportResponse = page.waitForResponse((response) => response.url() === `${webOrigin}/api/export`);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Eksporter mine data", exact: true }).click();
  const exported = await exportResponse;
  expect(exported.status()).toBe(200);
  expect(exported.headers()["cache-control"]).toContain("no-store");
  const download = await downloaded;
  try {
    expect(download.suggestedFilename()).toBe("lifehint-eksport.json");
    const data = JSON.parse(await readFile(await download.path(), "utf8")) as {
      format?: string;
      daily_entries?: { user_id: string }[];
    };
    expect(data.format).toBe("lifehint-private-export-v1");
    expect(data.daily_entries?.length).toBeGreaterThan(0);
    expect(data.daily_entries?.every((entry) => entry.user_id === victim.id)).toBe(true);
  } finally {
    await download.delete();
  }
  await page.getByRole("button", { name: "Slett konto", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Slett kontoen permanent", exact: true });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Skriv DELETE for å bekrefte").fill("DELETE");
  const deleted = page.waitForResponse((response) => response.url() === `${webOrigin}/api/account` && response.request().method() === "DELETE");
  await confirm.click();
  const deletion = await deleted;
  expect(deletion.status()).toBe(200);
  const result = await deletion.json() as { data?: { deleted?: boolean } };
  expect(result.data?.deleted).toBe(true);
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/dashboard")).status()).toBe(401);
  const victimAfter = await ownerSnapshot(victim);
  expect(Object.values(victimAfter).every((table) => table.count === 0), "All public/private victim domains must be empty.").toBe(true);
  for (const table of ["users", "sessions", "identities", "mfa_factors", "refresh_tokens"] as const) {
    const column = table === "users" ? "id" : "user_id";
    const [row] = await db!`select count(*)::int as count from ${db!(`auth.${table}`)} where ${db!(column)}::text=${victim.id}`;
    expect(row.count, `Deleted-owner Auth ${table} must be removed.`).toBe(0);
  }
  const [vault] = await db!`select count(*)::int as count from vault.secrets where id=${victim.vaultId!}`;
  const [queue] = await db!`select count(*)::int as count from pgmq.q_lifehint_jobs where msg_id=${victim.messageId!}`;
  expect(vault.count).toBe(0);
  expect(queue.count).toBe(0);
  await rejectLateWorker(victim.job!);
  expect(Object.values(await ownerSnapshot(victim)).every((table) => table.count === 0)).toBe(true);
  expect(await ownerSnapshot(survivor)).toEqual(survivorBefore);
  await assertSyntheticOwner(survivor);
  const [survivorVault] = await db!`select count(*)::int as count from vault.secrets where id=${survivor.vaultId!}`;
  const [survivorQueue] = await db!`select count(*)::int as count from pgmq.q_lifehint_jobs where msg_id=${survivor.messageId!}`;
  expect(survivorVault.count).toBe(1);
  expect(survivorQueue.count).toBe(1);

  await loginWithRealOtp(page, survivor);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Dine data", exact: true }).click();
  const logout = page.waitForResponse((response) => response.url() === `${webOrigin}/api/auth/logout` && response.request().method() === "POST");
  await page.getByRole("button", { name: "Logg ut", exact: true }).click();
  expect((await logout).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/dashboard")).status()).toBe(401);
});
