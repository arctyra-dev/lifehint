import { test, expect, type Page } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { createServerClient } from "@supabase/ssr";
import { assertTestDatabase } from "../scripts/local";
import type { ApiResponse, DailyEntry, DayView, SessionView } from "../src/contracts";

// Actual local Auth/mail/DB acceptance. No API interception or generated-link fallback.
// Credentials, OTPs, cookies, enrollment secrets and exports must stay out of artifacts.
test.use({ baseURL: "http://localhost:3018", trace: "off", screenshot: "off", video: "off" });
// Installed Playwright checks this flag before producing failure-page ARIA snapshots.
// Such snapshots could otherwise include a live enrollment secret or an OTP field.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";
test.describe.configure({ mode: "serial" });
test.setTimeout(150_000);

interface TestTarget { databaseUrl: string; apiUrl: string; publishableKey: string }
interface FixtureIdentity { id: string; email: string }
const fixtureEmails = ["demo@lifehint.test", "other@lifehint.test"] as const;
const testWebOrigin = "http://localhost:3018";
const testMailOrigin = "http://127.0.0.1:55334";
const hostedAuth = process.env.LIFEHINT_TEST_HOSTED_AUTH === "1";
let target: TestTarget;
let database: ReturnType<typeof postgres> | undefined;
let identities: FixtureIdentity[] = [];
let approvedTestTarget = false;

function assertLoopbackPort(address: string, port: string) {
  const url = new URL(address);
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.port !== port || (url.pathname !== "/" && url.pathname !== "")) throw new Error("Refusing a non-isolated LifeHint Auth test address.");
}

async function resetFixtureAuthentication() {
  if (!approvedTestTarget || !database || identities.length !== fixtureEmails.length) throw new Error("Fixture authentication cleanup was not authorized by the test guard.");
  // Validate ownership again inside the same transaction as each bounded cleanup.
  await database.begin(async (tx) => {
    const rows = await tx<FixtureIdentity[]>`select u.id,u.email from auth.users u join public.profiles p on p.user_id=u.id where u.id in ${tx(identities.map((item) => item.id))} and lower(u.email) in ${tx([...fixtureEmails])} and p.is_demo=true for update of p`;
    if (rows.length !== fixtureEmails.length || rows.some((row) => !identities.some((identity) => identity.id === row.id && identity.email === row.email))) throw new Error("Refusing cleanup: the trusted synthetic fixture identities changed.");
    const ids = rows.map((row) => row.id);
    await tx`delete from auth.mfa_factors where user_id in ${tx(ids)}`;
    await tx`delete from auth.sessions where user_id in ${tx(ids)}`;
  });
}

test.beforeAll(async () => {
  // Read only this ignored test file, in Node; never fall back to development env.
  target = JSON.parse(readFileSync(".local/test-env.json", "utf8")) as TestTarget;
  assertTestDatabase(target.databaseUrl);
  assertLoopbackPort(target.apiUrl, "55331");
  assertLoopbackPort(testWebOrigin, "3018");
  assertLoopbackPort(testMailOrigin, "55334");
  if (typeof target.publishableKey !== "string" || !target.publishableKey) throw new Error("The isolated Auth test publishable key is unavailable.");

  const response = await fetch(`${target.apiUrl}/auth/v1/settings`, { headers: { apikey: target.publishableKey } });
  if (!response.ok) throw new Error("Could not inspect isolated Auth test settings.");
  const settings = await response.json() as { disable_signup?: boolean; external?: { email?: boolean } };
  expect(settings.disable_signup, "The approved test configuration must keep public signup disabled; this suite never changes Auth settings.").toBe(true);
  expect(settings.external?.email, "The approved local email provider must be enabled before real OTP acceptance can run.").toBe(true);

  database = postgres(target.databaseUrl, { max: 1, prepare: false, debug: false, onnotice: () => {} });
  const rows = await database<FixtureIdentity[]>`select u.id,u.email from auth.users u join public.profiles p on p.user_id=u.id where lower(u.email) in ${database([...fixtureEmails])} and p.is_demo=true`;
  if (rows.length !== fixtureEmails.length || fixtureEmails.some((email) => !rows.some((row) => row.email === email))) throw new Error("Seed the two designated synthetic LifeHint test users before running Auth acceptance.");
  identities = rows;
  approvedTestTarget = true;
  await resetFixtureAuthentication();
});

test.afterAll(async () => {
  try { if (approvedTestTarget) await resetFixtureAuthentication(); }
  finally { await database?.end({ timeout: 5 }); }
});

function mailboxFor(email: string) {
  if (!fixtureEmails.some((fixture) => fixture === email)) throw new Error("Mail access is restricted to the designated synthetic fixtures.");
  return email.split("@")[0];
}
async function mailboxMessages(mailbox: string): Promise<{ id: string }[]> {
  const email = `${mailbox}@lifehint.test`;
  mailboxFor(email);
  const response = await fetch(`${testMailOrigin}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
  if (!response.ok) throw new Error("Could not read the isolated synthetic mail inbox.");
  const result = await response.json() as { messages?: unknown };
  const messages = result.messages;
  if (!Array.isArray(messages)) throw new Error("The isolated mail inbox returned an unexpected shape.");
  return messages.filter((message): message is { ID: string } => typeof message === "object" && message !== null && typeof message.ID === "string").map(message => ({ id: message.ID }));
}
async function deliveredOtp(mailbox: string, previousIds: Set<string>) {
  let code: string | undefined;
  await expect.poll(async () => {
    const messages = await mailboxMessages(mailbox);
    for (const message of messages.filter((item) => !previousIds.has(item.id))) {
      const response = await fetch(`${testMailOrigin}/api/v1/message/${encodeURIComponent(message.id)}`);
      if (!response.ok) continue;
      const email = await response.json() as { Text?: string; HTML?: string; To?: { Address?: string }[] };
      if (!email.To?.some(recipient => recipient.Address?.toLowerCase() === `${mailbox}@lifehint.test`)) continue;
      const text = [email.Text, email.HTML].filter((body): body is string => typeof body === "string").join("\n").replace(/https?:\/\/[^\s<>"']+/g, " ").replace(/<[^>]*>/g, " ");
      const candidates = [...new Set([...text.matchAll(/(?<!\d)(\d{6})(?!\d)/g)].map((match) => match[1]))];
      if (candidates.length === 1) { code = candidates[0]; return true; }
    }
    return false;
  }, { message: "A fresh six-digit OTP must arrive through the actual isolated mail provider; no token/link substitution is permitted.", timeout: 45_000, intervals: [250, 500, 1000] }).toBe(true);
  if (!code) throw new Error("No unambiguous delivered OTP was available.");
  return code;
}

async function loginByVisibleOtp(page: Page, email: typeof fixtureEmails[number], destination: "app" | "mfa" | "fixture" = "app") {
  const mailbox = mailboxFor(email);
  const previousIds = new Set((await mailboxMessages(mailbox)).map((message) => message.id));
  await page.goto("/login");
  await page.getByLabel("E-postadresse", { exact: true }).fill(email);
  const sentResponse = page.waitForResponse((response) => response.url() === `${testWebOrigin}/api/auth/code` && response.request().method() === "POST");
  await page.getByRole("button", { name: "Send innloggingskode", exact: true }).click();
  expect((await sentResponse).status(), "The real email OTP request must succeed.").toBe(200);
  let code = await deliveredOtp(mailbox, previousIds);
  await fillSensitiveCode(page, "Engangskode", code);
  code = "";
  const verifiedResponse = page.waitForResponse((response) => response.url() === `${testWebOrigin}/api/auth/verify` && response.request().method() === "POST");
  await page.getByRole("button", { name: "Logg inn", exact: true }).click();
  expect((await verifiedResponse).status(), "The actual delivered OTP must verify.").toBe(200);
  if (destination === "mfa") await expect(page.getByText("Bekreft innloggingen", { exact: true })).toBeVisible();
  if (destination === "app") await expect(page).toHaveURL(/\/today$/);
}

async function fillSensitiveCode(page: Page, label: string, code: string) {
  try { await page.getByLabel(label, { exact: true }).fill(code); }
  catch { throw new Error("The code field could not be filled; its value is intentionally omitted."); }
}

async function logoutByVisibleUi(page: Page) {
  const profile = page.waitForResponse(response => response.url() === `${testWebOrigin}/api/profile` && response.request().method() === "GET");
  await page.goto("/me");
  expect((await profile).status()).toBe(200);
  await page.getByRole("button", { name: "Dine data", exact: true }).click();
  const response = page.waitForResponse((item) => item.url() === `${testWebOrigin}/api/auth/logout` && item.request().method() === "POST");
  await page.getByRole("button", { name: "Logg ut", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
}

function totp(secret: string, counter = Math.floor(Date.now() / 30_000)) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const character of secret.toUpperCase().replace(/[\s=]/g, "")) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error("The synthetic enrollment returned an invalid Base32 secret.");
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes = Buffer.from(Array.from({ length: Math.floor(bits.length / 8) }, (_, index) => parseInt(bits.slice(index * 8, index * 8 + 8), 2)));
  if (!bytes.length) throw new Error("The synthetic enrollment returned an empty secret.");
  const timestamp = Buffer.alloc(8);
  timestamp.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", bytes).update(timestamp).digest();
  const offset = digest[digest.length - 1] & 15;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

test("anonymous access is restricted and public Supabase signup stays disabled", async ({ page }) => {
  const privateResponse = await page.request.get("/api/dashboard");
  expect(privateResponse.status()).toBe(401);
  const privateBody = await privateResponse.json() as { error?: { code?: string } };
  expect(privateBody.error?.code).toBe("UNAUTHENTICATED");
  const jobResponse = await page.request.get(`/api/jobs/${randomUUID()}`);
  expect(jobResponse.status()).toBe(401);

  const rest = await fetch(`${target.apiUrl}/rest/v1/daily_entries?select=id&limit=1`, { headers: { apikey: target.publishableKey } });
  expect([200, 401, 403]).toContain(rest.status);
  if (rest.status === 200) { const rows = await rest.json() as unknown; expect(Array.isArray(rows) && rows.length === 0).toBe(true); }

  const signup = await fetch(`${target.apiUrl}/auth/v1/signup`, { method: "POST", headers: { apikey: target.publishableKey, "Content-Type": "application/json" }, body: JSON.stringify({ email: `synthetic-uninvited-${randomUUID()}@lifehint.test`, password: `Synthetic-${randomUUID()}-A1!` }) });
  expect([400, 403, 422]).toContain(signup.status);
  const result = await signup.json() as { code?: string; error_code?: string };
  expect(result.error_code ?? result.code).toBe("signup_disabled");
});

test("hosted Today reuses its verified session until logout", async ({ page }) => {
  test.skip(!hostedAuth, "Requires the isolated hosted-auth test mode.");
  await loginByVisibleOtp(page, "demo@lifehint.test");
  const dayNote = page.locator("#day").getByLabel("Kort notat", { exact: true });
  const nightNote = page.locator("#night").getByLabel("Kort notat", { exact: true });
  await expect(dayNote).toBeVisible();
  let sessionRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/session") sessionRequests++;
  });

  const document = await page.reload();
  expect(document?.headers()["cache-control"]).toContain("no-store");
  await expect(dayNote).toBeVisible();
  await expect(nightNote).toBeVisible();
  expect(sessionRequests).toBe(0);

  const loginDocument = page.waitForResponse(response =>
    response.request().resourceType() === "document" && new URL(response.url()).pathname === "/login");
  await logoutByVisibleUi(page);
  expect((await loginDocument).status()).toBe(200);
  expect((await page.request.get("/api/dashboard")).status()).toBe(401);
  await page.goto("/today");
  await expect(page).toHaveURL(/\/login$/);
  await expect(dayNote).toHaveCount(0);
});

test("actual email OTP supports journal persistence, revision undo, export and logout", async ({ page }) => {
  await loginByVisibleOtp(page, "demo@lifehint.test");
  const sessionResponse = await page.request.get("/api/session");
  const session = await sessionResponse.json() as ApiResponse<SessionView>;
  expect(session.data?.user?.id).toBe(identities.find((identity) => identity.email === "demo@lifehint.test")?.id);
  expect(session.data?.profile?.isDemo).toBe(true);
  const date = "2026-01-02";
  const before = await page.request.get(`/api/day?date=${date}&kind=day`);
  expect(before.status()).toBe(200);
  const beforeDay = await before.json() as ApiResponse<DayView>;
  const firstNote = `Uavhengig syntetisk Auth-test ${randomUUID()}`;
  const secondNote = `${firstNote} · revidert`;
  await page.goto(`/register?date=${date}&kind=day`);
  const rating=beforeDay.data?.entry?.energy===3?2:3;
  const ratingLabel = rating === 2 ? "Lav" : "Middels";
  const ratingSave=page.waitForResponse(response=>response.url()===`${testWebOrigin}/api/day`&&response.request().method()==="PUT");
  await page.locator("#day").getByRole("radio", { name: ratingLabel, exact: true }).check();
  const ratingResponse=await ratingSave;expect(ratingResponse.status()).toBe(200);
  const rated=await ratingResponse.json() as ApiResponse<DailyEntry>;
  expect(rated.data?.revision).toBe((beforeDay.data?.entry?.revision??0)+1);
  expect(rated.data?.energy).toBe(rating);
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  await page.locator("#day").getByLabel("Kort notat", { exact: true }).fill(firstNote);
  const firstSave = page.waitForResponse((response) => response.url() === `${testWebOrigin}/api/day` && response.request().method() === "PUT");
  await page.locator("#day").getByLabel("Kort notat",{exact:true}).blur();
  const firstResponse = await firstSave;
  expect(firstResponse.status()).toBe(200);
  const first = await firstResponse.json() as ApiResponse<DailyEntry>;
  expect(first.data?.revision).toBe((rated.data?.revision ?? 0) + 1);
  expect(first.data?.note).toBe(firstNote);expect(first.data?.energy).toBe(rating);
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  await page.reload();
  await expect(page.locator("#day").getByLabel("Kort notat", { exact: true })).toHaveValue(firstNote);
  await expect(page.locator("#day").getByRole("radio", { name: ratingLabel, exact: true })).toBeChecked();
  await page.locator("#day").getByLabel("Kort notat", { exact: true }).fill(secondNote);
  const secondSave = page.waitForResponse((response) => response.url() === `${testWebOrigin}/api/day` && response.request().method() === "PUT");
  await page.locator("#day").getByLabel("Kort notat",{exact:true}).blur();
  const secondResponse = await secondSave;
  expect(secondResponse.status()).toBe(200);
  const second = await secondResponse.json() as ApiResponse<DailyEntry>;
  expect(second.data?.revision).toBe((first.data?.revision ?? 0) + 1);
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  await expect(page.getByRole("button", { name: "Angre siste endring", exact: true })).toHaveCount(0);
  // The ordinary journal no longer displays a receipt/undo toolbar. Keep API
  // revision undo coverage independently of that presentation choice.
  const undone=await page.request.post("/api/day/undo",{headers:{Origin:testWebOrigin},data:{entryId:second.data!.id,revision:second.data!.revision,requestId:randomUUID()}});
  expect(undone.status()).toBe(200);
  await page.reload();
  await expect(page.locator("#day").getByLabel("Kort notat", { exact: true })).toHaveValue(firstNote);
  const after = await page.request.get(`/api/day?date=${date}&kind=day`);
  const afterDay = await after.json() as ApiResponse<DayView>;
  expect(afterDay.data?.entry?.revision).toBe((second.data?.revision ?? 0) + 1);

  await page.goto("/me");
  await page.getByRole("button", { name: "Dine data", exact: true }).click();
  const exportedResponse = page.waitForResponse((response) => response.url() === `${testWebOrigin}/api/export`);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Eksporter mine data", exact: true }).click();
  const exportResponse = await exportedResponse;
  expect(exportResponse.status()).toBe(200);
  expect(exportResponse.headers()["cache-control"]).toContain("no-store");
  // Chromium handles attachments through the download stream; the intercepted
  // response body can be empty even when the actual download is complete.
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe("lifehint-eksport.json");
  expect(await download.failure()).toBeNull();
  const stream = await download.createReadStream();
  if (!stream) throw new Error("The private synthetic export download was unavailable.");
  const chunks: Buffer[] = [];
  let exportBytes = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    exportBytes += bytes.length;
    if (exportBytes > 20 * 1024 * 1024) throw new Error("Synthetic export exceeded the bounded test size.");
    chunks.push(bytes);
  }
  const exported = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { format?: string; daily_entries?: { id: string; note: string; user_id: string }[]; entry_revisions?: { entry_id: string }[] };
  expect(exported.format).toBe("lifehint-private-export-v1");
  expect(exported.daily_entries?.some((entry) => entry.id === first.data?.id && entry.note === firstNote)).toBe(true);
  expect(exported.daily_entries?.every((entry) => entry.user_id === session.data?.user?.id)).toBe(true);
  expect(exported.entry_revisions?.filter((revision) => revision.entry_id === first.data?.id).length).toBeGreaterThanOrEqual(4);
  await download.delete();
  await logoutByVisibleUi(page);
  const loggedOut = await page.request.get(`/api/day?date=${date}&kind=day`);
  expect(loggedOut.status()).toBe(401);
});

test("an existing TOTP factor gates a later email session until MFA verification", async ({ page }) => {
  // Public RFC 6238 SHA-1 test vector, truncated to the six digits used by Auth.
  expect(totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1)).toBe("287082");
  await loginByVisibleOtp(page, "other@lifehint.test", "fixture");
  // Provision the existing factor through isolated Supabase Auth as the synthetic
  // user. LifeHint only exposes the challenge for already-enrolled accounts.
  const cookies = await page.context().cookies(testWebOrigin);
  const authUrl = new URL(target.apiUrl);
  if (hostedAuth) authUrl.hostname = "localhost.";
  const supabase = createServerClient(authUrl.origin, target.publishableKey, {
    cookies: { getAll: () => cookies, setAll: () => {} },
  });
  const { data: factor } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Syntetisk" });
  if (!factor) throw new Error("The isolated synthetic TOTP factor could not be created.");
  let secret = factor.totp.secret;
  const firstCounter = Math.floor(Date.now() / 30_000);
  const { error: verificationError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(secret, firstCounter) });
  if (verificationError) throw new Error("The isolated synthetic TOTP factor could not be verified.");
  // The browser keeps its original AAL1 cookies, so settings now require MFA.
  // End that session through the logout route before signing in again.
  const preChallenge = await page.request.get("/api/session");
  expect((await preChallenge.json() as ApiResponse<SessionView>).data?.mfa?.required).toBe(true);
  expect((await page.request.post("/api/auth/logout", { headers: { Origin: testWebOrigin } })).status()).toBe(200);
  await loginByVisibleOtp(page, "other@lifehint.test", "mfa");
  const pendingResponse = await page.request.get("/api/session");
  const pending = await pendingResponse.json() as ApiResponse<SessionView>;
  expect(pending.data?.mfa?.required).toBe(true);
  const denied = await page.request.get("/api/dashboard");
  expect(denied.status()).toBe(403);
  const deniedBody = await denied.json() as { error?: { code?: string } };
  expect(deniedBody.error?.code).toBe("MFA_REQUIRED");
  // Avoid reusing an already consumed time step, without logging either secret or code.
  await expect.poll(() => Math.floor(Date.now() / 30_000), { timeout: 35_000, intervals: [500] }).toBeGreaterThan(firstCounter);
  let code = totp(secret);
  secret = "";
  await fillSensitiveCode(page, "Sekssifret kode fra autentiseringsappen", code);
  code = "";
  const challenged = page.waitForResponse((response) => response.url() === `${testWebOrigin}/api/auth/mfa/verify`);
  await page.getByRole("button", { name: "Bekreft innlogging", exact: true }).click();
  expect((await challenged).status()).toBe(200);
  await expect(page).toHaveURL(/\/today$/);
  expect((await page.request.get("/api/dashboard")).status()).toBe(200);
  await logoutByVisibleUi(page);
});

test("actual email OTP supports structured event persistence, replay, revision and export", async ({ page }) => {
  expect((await page.request.get(`/api/events/${randomUUID()}/metrics`)).status()).toBe(401);
  await loginByVisibleOtp(page,"demo@lifehint.test");
  const owner=identities.find(identity=>identity.email==="demo@lifehint.test")!;
  const title=`Syntetisk hendelseskontroll ${randomUUID()}`;
  let eventId:string|undefined;
  let foreignEventId:string|undefined;
  const metricExternalId=`synthetic-event-metric-${randomUUID()}`;
  try {
    await page.goto("/health?section=events");
    await page.getByRole("button",{name:"Legg til hendelse",exact:true}).click();
    const editor=page.getByRole("dialog",{name:"Legg til hendelse",exact:true});
    await editor.getByLabel("Tittel",{exact:true}).fill(title);
    await editor.getByLabel("Fra dato",{exact:true}).fill("2026-01-03");
    await editor.getByLabel("Til dato (valgfritt)",{exact:true}).fill("2026-01-05");
    await editor.getByLabel("Beskrivelse",{exact:true}).fill("Uavhengig syntetisk beskrivelse");
    await editor.getByRole("button",{name:"Tiltak",exact:true}).click();
    await editor.getByLabel("Navn på tiltak 1").fill("Syntetisk hvile");
    const created=page.waitForResponse(response=>response.url()===`${testWebOrigin}/api/events`&&response.request().method()==="POST");
    await editor.getByRole("button",{name:"Lagre hendelse",exact:true}).click();
    const response=await created;expect(response.status()).toBe(200);
    const result=await response.json() as {data:{id:string;revision:number}};eventId=result.data.id;
    const other=identities.find(identity=>identity.email==="other@lifehint.test")!;
    const [foreign]=await database!`insert into public.health_events(user_id,type,title,start_date,end_date) values(${other.id},'illness',${title},'2026-01-03','2026-01-05') returning id`;
    foreignEventId=String(foreign.id);
    expect((await page.request.get(`/api/events/${foreignEventId}/metrics`)).status()).toBe(404);
    await database!`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone,known_at) values(${owner.id},'2026-01-03','stress',0,'score',${database!.json({provider:'garmin'})},'garmin',${metricExternalId},'Europe/Oslo',now())`;
    const metrics=await page.request.get(`/api/events/${eventId}/metrics`);
    expect(metrics.status()).toBe(200);expect(metrics.headers()["cache-control"]).toContain("no-store");
    const metricData=(await metrics.json()).data;
    expect(metricData.displayedInterval).toEqual({from:'2026-01-03',to:'2026-01-05'});
    expect(metricData.series.find((series:{code:string})=>series.code==='stress').points[0]).toEqual({date:'2026-01-03',value:0});
    const input=response.request().postDataJSON();
    const replay=await page.request.post("/api/events",{data:input,headers:{Origin:testWebOrigin}});expect(replay.status()).toBe(200);
    expect((await replay.json()).data.id).toBe(eventId);
    const rows=await database!`select id,actions from public.health_events where user_id=${owner.id} and title=${title}`;expect(rows).toHaveLength(1);expect(rows[0].actions).toMatchObject([{title:"Syntetisk hvile"}]);
    await page.reload();
    const card=page.getByRole("article",{name:title,exact:true});
    const januaryGroup=page.getByRole("button",{name:/^(januar|2026)\s+\d+$/i});
    await expect.poll(async()=>await card.isVisible()||await januaryGroup.isVisible()).toBe(true);
    if(!await card.isVisible()){
      await januaryGroup.click();
      await page.getByRole("button",{name:`Vis hendelse: ${title}`,exact:true}).click();
    }
    await expect(card).toContainText("Syntetisk hvile");
    await card.getByRole("button",{name:"Rediger hendelse",exact:true}).click();
    const edit=page.getByRole("dialog",{name:"Rediger hendelse",exact:true});await edit.getByLabel("Beskrivelse",{exact:true}).fill("Syntetisk rettelse");
    const changed=page.waitForResponse(item=>item.url()===`${testWebOrigin}/api/events/${eventId}`&&item.request().method()==="PATCH");
    await edit.getByRole("button",{name:"Lagre hendelse",exact:true}).click();expect((await changed).status()).toBe(200);
    const [saved]=await database!`select revision,notes from public.health_events where user_id=${owner.id} and id=${eventId}`;expect(saved.revision).toBe(result.data.revision+1);expect(saved.notes).toBe("Syntetisk rettelse");
    const exported=await page.request.get("/api/export");expect(exported.status()).toBe(200);expect(exported.headers()["cache-control"]).toContain("no-store");
    const data=await exported.json();expect(data.health_events.some((item:{id:string})=>item.id===eventId)).toBe(true);expect(data.healthEventRequests.filter((item:{event_id:string})=>item.event_id===eventId)).toHaveLength(2);
    await logoutByVisibleUi(page);
  }finally{
    if(approvedTestTarget&&database){
      await database`delete from public.daily_metrics where user_id=${owner.id} and external_id=${metricExternalId}`;
      if(foreignEventId)await database`delete from public.health_events where id=${foreignEventId} and title=${title}`;
    }
    if(eventId&&approvedTestTarget&&database)await database`delete from public.health_events where user_id=${owner.id} and id=${eventId} and title=${title}`;
  }
});
