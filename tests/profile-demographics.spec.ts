import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { assertTestDatabase } from "../scripts/local";

test.use({ serviceWorkers: "block", trace: "off" });
test.setTimeout(90000);
const target = JSON.parse(readFileSync(".local/test-env.json", "utf8")) as { databaseUrl: string; apiUrl: string; serviceKey: string };
assertTestDatabase(target.databaseUrl);
const authUrl = new URL(target.apiUrl);
if (authUrl.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(authUrl.hostname) || authUrl.port !== "55331") throw new Error("Wrong isolated LifeHint auth");
const db = postgres(target.databaseUrl, { max: 1, prepare: false });
const admin = createClient(target.apiUrl, target.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const owners: string[] = [], headers = { Origin: "http://localhost:3018" };
test.afterAll(async () => { for (const id of owners) await admin.auth.admin.deleteUser(id); await db.end(); });
async function login(page: Page) {
  const email = `demographics-${crypto.randomUUID()}@synthetic.test`;
  const user = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (user.error || !user.data.user) throw new Error("Synthetic owner creation failed");
  const id = user.data.user.id; owners.push(id);
  await db`insert into public.profiles(user_id,is_demo,display_name) values(${id},true,'Syntetisk profiltest')`;
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error) throw new Error("Synthetic login failed");
  expect((await page.request.post("/api/auth/verify", { data: { email, token: link.data.properties.email_otp }, headers })).status()).toBe(200);
  return id;
}

for (const mobile of [false, true]) test(`optional demographics persist, clear and validate ${mobile ? "mobile dark" : "desktop light"}`, async ({ page }) => {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1365, height: 980 });
  await page.emulateMedia({ colorScheme: mobile ? "dark" : "light" });
  await page.clock.install({ time: new Date("2026-10-25T23:30:00Z") });
  const id = await login(page), errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  let writes = 0; page.on("request", request => { if (request.method() === "PATCH" && new URL(request.url()).pathname === "/api/profile") writes++; });
  await page.goto("/settings");
  const profileSettings = page.getByRole("button", { name: "Profil og utseende", exact: true });
  await profileSettings.click();
  const birth = page.getByLabel("Fødselsdato", { exact: false }), sex = page.getByRole("combobox", { name: /Biologisk kjønn/ }), save = page.getByRole("button", { name: "Lagre profil", exact: true });
  async function saveProfile() {
    const response = page.waitForResponse(response => new URL(response.url()).pathname === "/api/profile" && response.request().method() === "PATCH");
    await save.click(); expect((await response).status()).toBe(200); await expect(save).toBeEnabled();
  }
  await expect(birth).toHaveValue(""); await expect(sex).toContainText("Ikke oppgitt"); await expect(page.getByText("Alder: Ikke oppgitt", { exact: true })).toBeVisible();
  expect(writes).toBe(0);
  await birth.fill("2000-10-26"); await expect(page.getByText("Alder: 26 år", { exact: true })).toBeVisible();
  await sex.click(); await expect(page.getByRole('option',{name:'Interkjønn',exact:true})).toHaveCount(0);await expect(page.getByRole('option')).toHaveCount(3);await page.getByRole("option", { name: "Mann", exact: true }).click();
  const defaultSleep=page.getByRole('combobox',{name:/Standard soveforhold/});await expect(defaultSleep).toContainText('Ikke oppgitt');await defaultSleep.click();await page.getByRole('option',{name:'Alene',exact:true}).click();
  await saveProfile();
  await expect.poll(async () => (await db`select biological_sex from public.profiles where user_id=${id}`)[0]?.biological_sex).toBe("male");
  await expect.poll(async () => (await db`select default_sleeping_arrangement from public.profiles where user_id=${id}`)[0]?.default_sleeping_arrangement).toBe('alone');
  await page.reload(); await profileSettings.click(); await expect(birth).toHaveValue("2000-10-26"); await expect(sex).toContainText("Mann"); await expect(page.getByText("Alder: 26 år", { exact: true })).toBeVisible();
  await page.getByLabel("Navn", { exact: true }).fill("Syntetisk oppdatert profil"); await saveProfile();
  await page.reload(); await profileSettings.click(); await expect(page.getByLabel("Navn", { exact: true })).toHaveValue("Syntetisk oppdatert profil"); await expect(birth).toHaveValue("2000-10-26"); await expect(sex).toContainText("Mann");
  await expect(defaultSleep).toContainText('Alene');await defaultSleep.click();await page.getByRole('option',{name:'Ikke oppgitt',exact:true}).click();
  await page.getByRole("button", { name: "Fjern fødselsdato", exact: true }).click(); await sex.click(); await page.getByRole("option", { name: "Ikke oppgitt", exact: true }).click(); await saveProfile();
  await expect.poll(async () => (await db`select birth_date,biological_sex from public.profiles where user_id=${id}`)[0]).toEqual({ birth_date: null, biological_sex: null });
  await expect.poll(async () => (await db`select default_sleeping_arrangement from public.profiles where user_id=${id}`)[0]?.default_sleeping_arrangement).toBeNull();
  await page.reload(); await profileSettings.click(); await expect(birth).toHaveValue(""); await expect(sex).toContainText("Ikke oppgitt"); await expect(page.getByText("Alder: Ikke oppgitt", { exact: true })).toBeVisible();
  const beforeInvalid = writes;
  await birth.fill("9999-12-31"); await save.click();
  expect(await birth.evaluate(node => (node as HTMLInputElement).validity.rangeOverflow)).toBe(true); expect(writes).toBe(beforeInvalid);
  for (const data of [{ birthDate: "2001-02-29" }, { birthDate: "9999-12-31" }, { biologicalSex: "unknown" },{biologicalSex:'intersex'},{defaultSleepingArrangement:'invalid'}]) expect((await page.request.patch("/api/profile", { data, headers })).status()).toBe(400);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator("html")).toHaveClass(mobile ? /dark/ : /light/);
  await page.emulateMedia({ colorScheme: mobile ? "light" : "dark" }); await expect(page.locator("html")).toHaveClass(mobile ? /light/ : /dark/);
  expect(errors).toEqual([]);
});
