import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { DailyEntry, EntryInput, SessionView } from "../src/contracts";

// Independent synthetic browser fixtures. These tests never call an AI or health provider.
const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk demo", timeZone: "Europe/Oslo", isDemo: false, mfaEnabled: false, aiConsent: true, autoLog: true };
const session: SessionView = { user: { id: profile.userId, email: "synthetic@example.test" }, profile, capabilities: { openai: true, garmin: false, frost: false }, budget: { month: "2026-10", limitUsd: 10, spentUsd: 0, reservedUsd: 0 } };
test.use({ baseURL: process.env.LIFEHINT_UI_URL ?? "http://localhost:3018", serviceWorkers: "block", launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {} });

async function fixtureApi(page: Page) {
  let entry: DailyEntry | null = null;
  let lastInput: EntryInput | null = null;
  const inputs: EntryInput[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.slice(5);
    let data: unknown;
    if (endpoint === "session") data = session;
    else if (endpoint === "places") data = { places: [], stays: [] };
    else if (endpoint === "day" && request.method() === "GET") data = { date: url.searchParams.get("date"), kind: url.searchParams.get("kind"), entry: entry?.kind === url.searchParams.get("kind") ? entry : null, metrics: [], sleep: null, activities: [], weather: null, events: [] };
    else if (endpoint === "day" && request.method() === "PUT") {
      const input = request.postDataJSON() as EntryInput;
      lastInput = input;inputs.push(input);
      if (input.expectedRevision !== (entry?.revision ?? 0)) return route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Registreringen er endret. Hent den lagrede versjonen." } } });
      entry = { ...input, id: "22222222-2222-4222-8222-222222222222", revision: (entry?.revision ?? 0) + 1, createdAt: "2026-10-23T10:00:00Z", updatedAt: "2026-10-23T10:00:00Z", source: { provider: "demo", label: "Syntetisk test" } };
      data = entry;
    }
    else if (endpoint === "profile") data = { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] };
    else if (endpoint === "connections") data = { connections: [] };
    else if (endpoint === "events") data = { events: [] };
    else if (endpoint === "insights") data = { insights: [] };
    else if (endpoint === "history") data = { days: [] };
    else return route.fulfill({ status: 503, json: { error: { code: "SYNTHETIC_UNAVAILABLE", message: "Utilgjengelig i denne syntetiske testen." } } });
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  return { input: () => lastInput, inputs: () => inputs };
}
const evidence = path.join(process.cwd(), ".superpowers/sdd/2026-10-23-lifehint-local-first-draft/ui-evidence");

test("system theme follows the device while explicit light and dark choices persist", async ({ page }) => {
  await fixtureApi(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Profil og utseende", exact: true }).click();
  await expect(page.getByRole("radio", { name: "System", exact: true })).toBeChecked();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("radio", { name: "Mørkt", exact: true }).check();
  await page.reload();
  await page.getByRole("button", { name: "Profil og utseende", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("radio", { name: "Mørkt", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "Lyst", exact: true }).check();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.reload();
  await page.getByRole("button", { name: "Profil og utseende", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Lyst", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "System", exact: true }).check();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("manual day keeps unknown values and saves without a persistent receipt toolbar", async ({ page }) => {
  const state = await fixtureApi(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/register?date=2026-10-22&kind=day");
  await expect(page.getByRole("heading", { name: "Denne dagen", exact: true })).toBeVisible();
  await page.locator("#day").getByRole("radio", { name: "2 av 5", exact: true }).click();
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  await page.locator("#day").getByLabel("Kort notat", { exact: true }).fill("Dette er et uavhengig syntetisk testnotat.");
  expect(state.input()?.note).toBe("");
  await page.locator("#day").getByLabel("Kort notat",{exact:true}).blur();
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  await page.locator("#day").getByRole("button", { name: "Faktor", exact: true }).click();
  await page.getByLabel("Søk etter faktor").fill("Mentalt");
  await page.getByRole("button", { name: "Mentalt stress Dagen" }).click();
  await page.getByRole("dialog",{name:"Mulige påvirkningsfaktorer"}).getByRole("button",{name:"Lagre faktorer",exact:true}).click();
  await expect.poll(()=>state.inputs().length).toBe(3);
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  expect(state.input()).toMatchObject({ date: "2026-10-22", kind: "day", energy: 2, quality: null, note:"Dette er et uavhengig syntetisk testnotat.",placeId: null, factors: [{ code: "stress", value: true }], symptoms: [], rememberedLater: true });
  expect(state.inputs()[0].expectedRevision).toBe(0);
  expect(state.inputs().map(input=>input.expectedRevision)).toEqual(state.inputs().map((_,index)=>index));
  await mkdir(evidence, { recursive: true });
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(evidence, "register-desktop-light.png"), fullPage: true });
  await page.screenshot({ path: path.join(evidence, "register-desktop-light-viewport.png") });
  await expect(page.getByRole("button", { name: "Angre siste endring" })).toHaveCount(0);
  await expect(page.locator("#day").getByRole("button",{name:"Mentalt stress",exact:true})).toBeVisible();
  await expect(page.locator("#day").getByRole("radio",{name:"2 av 5",exact:true})).toBeChecked();
  await expect(page.locator("#day").getByLabel("Kort notat",{exact:true})).toHaveValue("Dette er et uavhengig syntetisk testnotat.");
});

test("a symptom badge is saved without inventing severity", async ({ page }) => {
  const state = await fixtureApi(page);
  await page.goto("/register?date=2026-10-22&kind=day");
  await page.locator("#day").getByRole("button", { name: "Sykdomssymptom", exact: true }).click();
  await page.getByLabel("Navn på symptom", { exact: true }).fill("Syntetisk testsymptom");
  await page.getByRole("button", { name: "Legg til symptom", exact: true }).click();
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  expect(state.input()?.symptoms).toEqual([expect.objectContaining({ label: "Syntetisk testsymptom", severity: null })]);
  await expect(page.locator("#day").getByRole("button", { name: "Syntetisk testsymptom", exact: true })).toBeVisible();
});

test("mobile night and theme remain usable without overflow", async ({ page }) => {
  await fixtureApi(page);
  await page.setViewportSize({ width: 360, height: 900 });
  await page.goto("/register?date=2026-10-22&kind=night");
  await expect(page.locator("#night").getByLabel("Kort notat")).toBeVisible();
  await page.locator("#night").getByRole("radio", { name: "4 av 5", exact: true }).click();
  await expect(page.locator("#night").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await mkdir(evidence, { recursive: true });
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(evidence, "register-mobile-light.png"), fullPage: true });
  await page.screenshot({ path: path.join(evidence, "register-mobile-light-viewport.png") });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Profil og utseende", exact: true }).click();
  await page.getByRole("radio", { name: "Mørkt", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.goto("/register?date=2026-10-22&kind=night");
  await expect(page.locator("#night").getByLabel("Kort notat")).toBeVisible();
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(evidence, "register-mobile-dark.png"), fullPage: true });
  await page.screenshot({ path: path.join(evidence, "register-mobile-dark-viewport.png") });
});
