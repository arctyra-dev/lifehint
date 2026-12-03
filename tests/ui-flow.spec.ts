import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { DailyEntry, EntryInput, SessionView } from "../src/contracts";

// Independent synthetic browser fixtures. These tests never call an AI or health provider.
const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk demo", timeZone: "Europe/Oslo", isDemo: false, mfaEnabled: false, aiConsent: true, autoLog: true };
const session: SessionView = { user: { id: profile.userId, email: "synthetic@example.test" }, profile, capabilities: { openai: true, garmin: false, frost: false }, budget: { month: "2026-10", limitUsd: 10, spentUsd: 0, reservedUsd: 0 } };
test.use({ baseURL: process.env.LIFEHINT_UI_URL ?? "http://localhost:3018", serviceWorkers: "block", launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {} });

async function fixtureApi(page: Page, savedCapture = false, deferCapture = false) {
  let entry: DailyEntry | null = null;
  let lastInput: EntryInput | null = null;
  const inputs:EntryInput[]=[];const priorEntries:Array<DailyEntry|null>=[];
  let captureRequests = 0;
  let releaseCapture: () => void = () => undefined;
  const captureGate = deferCapture ? new Promise<void>(resolve => { releaseCapture = resolve; }) : Promise.resolve();
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.slice(5);
    let data: unknown;
    if (endpoint === "captures") { captureRequests += 1; await captureGate; }
    if (endpoint === "session") data = session;
    else if (endpoint === "places") data = { places: [], stays: [] };
    else if (endpoint === "day" && request.method() === "GET") data = { date: url.searchParams.get("date"), kind: url.searchParams.get("kind"), entry: entry?.kind === url.searchParams.get("kind") ? entry : null, metrics: [], sleep: null, activities: [], weather: null, events: [] };
    else if (endpoint === "day" && request.method() === "PUT") {
      const input = request.postDataJSON() as EntryInput;
      lastInput = input;inputs.push(input);
      if (input.expectedRevision !== (entry?.revision ?? 0)) return route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Registreringen er endret. Hent den lagrede versjonen." } } });
      priorEntries.push(entry?structuredClone(entry):null);
      entry = { ...input, id: "22222222-2222-4222-8222-222222222222", revision: (entry?.revision ?? 0) + 1, createdAt: "2026-10-23T10:00:00Z", updatedAt: "2026-10-23T10:00:00Z", source: { provider: "demo", label: "Syntetisk test" } };
      data = entry;
    } else if (endpoint === "day/undo") { const before=priorEntries.pop();entry=before?{...before,revision:(entry?.revision??0)+1}:null;data={undone:true}; }
    else if (endpoint === "profile") data = { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] };
    else if (endpoint === "connections") data = { connections: [] };
    else if (endpoint === "events") data = { events: [] };
    else if (endpoint === "insights") data = { insights: [] };
    else if (endpoint === "history") data = { days: [] };
    else if (endpoint === "captures" && savedCapture) {
      entry = { id: "22222222-2222-4222-8222-222222222222", date: "2026-10-22", kind: "day", energy: 4, quality: null, note: "Syntetisk notat lagret fra tekst.", factors: [], symptoms: [], placeId: null, rememberedLater: true, revision: (entry?.revision ?? 0) + 1, createdAt: "2026-10-23T10:00:00Z", updatedAt: "2026-10-23T10:05:00Z", source: { provider: "demo" } };
      data = { id: "33333333-3333-4333-8333-333333333333", status: "saved", date: entry.date, kind: entry.kind, transcript: "Syntetisk testtekst", items: [{ id: "44444444-4444-4444-8444-444444444444", type: "note", date: entry.date, kind: entry.kind, label: "Syntetisk notat", value: entry.note, status: "saved", clarification: null }], error: null, createdAt: entry.createdAt, updatedAt: entry.updatedAt };
    }
    else if (endpoint === "captures") data = { id: "33333333-3333-4333-8333-333333333333", status: "needs_clarification", date: "2026-10-22", kind: "day", transcript: "Syntetisk testtekst", items: [{ id: "44444444-4444-4444-8444-444444444444", type: "note", date: null, kind: null, label: "Syntetisk notat", value: "Et notat som må avklares", status: "draft", clarification: "Hvilken dato og dag eller natt gjelder dette?" }], error: null, createdAt: "2026-10-23T10:00:00Z", updatedAt: "2026-10-23T10:00:00Z" };
    else return route.fulfill({ status: 503, json: { error: { code: "SYNTHETIC_UNAVAILABLE", message: "Utilgjengelig i denne syntetiske testen." } } });
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  return { input: () => lastInput,inputs:()=>inputs, captures: () => captureRequests, releaseCapture };
}
const evidence = path.join(process.cwd(), ".superpowers/sdd/2026-10-23-lifehint-local-first-draft/ui-evidence");

test("system theme follows the device while explicit light and dark choices persist", async ({ page }) => {
  await fixtureApi(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/settings");
  await expect(page.getByRole("radio", { name: "System", exact: true })).toBeChecked();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("radio", { name: "Mørkt", exact: true }).check();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("radio", { name: "Mørkt", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "Lyst", exact: true }).check();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.reload();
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
  await page.getByRole("radio", { name: "Mørkt", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.goto("/register?date=2026-10-22&kind=night");
  await expect(page.locator("#night").getByLabel("Kort notat")).toBeVisible();
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(evidence, "register-mobile-dark.png"), fullPage: true });
  await page.screenshot({ path: path.join(evidence, "register-mobile-dark-viewport.png") });
});

test("typed capture leaves ambiguous facts as drafts with concrete clarification controls", async ({ page }) => {
  await fixtureApi(page);
  await page.goto("/register?date=2026-10-22&kind=day");
  await expect(page.locator("#day").getByLabel("Beskriv dagen")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start opptak", exact: true })).toHaveCount(0);
  await page.locator("#day").getByLabel("Beskriv dagen").fill("Et uavhengig syntetisk notat.");
  await page.locator("#day").getByRole("button", { name: "Tolk og registrer", exact: true }).click();
  await expect(page.getByText("Ikke lagret", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Gjelder dato")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Lagre avklaringer" })).toHaveCount(0);
  await page.locator("#day").getByRole("button", { name: "Utelat opplysningen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Lagre avklaringer" })).toBeVisible();
  await expect(page.getByText("Foreslått verdi (JSON)")).toHaveCount(0);
});

test("a pristine manual form adopts a saved capture and its revision", async ({ page }) => {
  const state = await fixtureApi(page, true);
  await page.goto("/register?date=2026-10-22&kind=day");
  await expect(page.locator("#day").getByLabel("Kort notat", { exact: true })).toHaveValue("");
  await page.locator("#day").getByLabel("Beskriv dagen").fill("Syntetisk test som lagrer en opplysning.");
  await page.locator("#day").getByRole("button", { name: "Tolk og registrer", exact: true }).click();
  await expect(page.locator("#day").getByLabel("Kort notat", { exact: true })).toHaveValue("Syntetisk notat lagret fra tekst.");
  await expect(page.locator("#day").getByRole("radio", { name: "4 av 5", exact: true })).toBeChecked();
  await page.locator("#day").getByLabel("Kort notat", { exact: true }).fill("Syntetisk notat lagret fra tekst. Manuell tilføyelse.");
  await page.locator("#day").getByLabel("Kort notat",{exact:true}).blur();
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  expect(state.input()).toMatchObject({ expectedRevision: 1, energy: 4, note: "Syntetisk notat lagret fra tekst. Manuell tilføyelse." });
});

test("a delayed capture response preserves later manual edits until explicit comparison and refresh", async ({ page }) => {
  const state = await fixtureApi(page, true, true);
  await page.goto("/register?date=2026-10-22&kind=day");
  await page.locator("#day").getByRole("radio", { name: "2 av 5", exact: true }).click();
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  await page.locator("#day").getByLabel("Beskriv dagen").fill("En separat syntetisk opplysning.");
  await page.locator("#day").getByRole("button", { name: "Tolk og registrer", exact: true }).click();
  await expect.poll(state.captures).toBe(1);
  await page.locator("#day").getByLabel("Kort notat", { exact: true }).fill("Mitt uferdige syntetiske utkast.");
  state.releaseCapture();
  await expect(page.getByRole("button", { name: "Sammenlign med lagret versjon" })).toBeVisible();
  await expect(page.locator("#day").getByLabel("Kort notat", { exact: true })).toHaveValue("Mitt uferdige syntetiske utkast.");
  await expect(page.locator("#day").getByRole("radio", { name: "2 av 5", exact: true })).toBeChecked();
  expect(state.inputs()).toHaveLength(1);
  await page.getByRole("button", { name: "Sammenlign med lagret versjon" }).click();
  await expect(page.getByRole("dialog")).toContainText("Mitt uferdige syntetiske utkast.");
  await expect(page.getByRole("dialog")).toContainText("Syntetisk notat lagret fra tekst.");
  await page.getByRole("button", { name: "Behold utkastet", exact: true }).click();
  await expect(page.locator("#day").getByLabel("Kort notat", { exact: true })).toHaveValue("Mitt uferdige syntetiske utkast.");
  await page.getByRole("button", { name: "Sammenlign med lagret versjon" }).click();
  await page.getByRole("button", { name: "Last inn lagret versjon", exact: true }).click();
  await expect(page.locator("#day").getByLabel("Kort notat", { exact: true })).toHaveValue("Syntetisk notat lagret fra tekst.");
  await expect(page.locator("#day").getByRole("radio", { name: "4 av 5", exact: true })).toBeChecked();
  expect(state.inputs()).toHaveLength(1);
  await page.locator("#day").getByRole("radio",{name:"3 av 5",exact:true}).click();
  await expect(page.locator("#day").getByRole("status").filter({hasText:/^Lagret$/})).toBeVisible();
  expect(state.input()).toMatchObject({expectedRevision:2,energy:3,note:"Syntetisk notat lagret fra tekst."});
});

test("automatic capture requires saving overlapping manual changes first", async ({ page }) => {
  const state = await fixtureApi(page, true);
  await page.goto("/register?date=2026-10-22&kind=day");
  const day = page.locator("#day");
  await day.getByLabel("Beskriv dagen", { exact: true }).fill("Uavhengig syntetisk beskrivelse.");
  await expect(day.getByRole("button", { name: "Tolk og registrer", exact: true })).toBeEnabled();
  await day.getByLabel("Kort notat", { exact: true }).fill("Mitt syntetiske manuelle utkast.");
  await expect(day.getByRole("button", { name: "Tolk og registrer", exact: true })).toBeDisabled();
  await expect(day.getByText("Lagre endringene i skjemaet før automatisk registrering.", { exact: true })).toBeVisible();
  expect(state.captures()).toBe(0);
  await day.getByLabel("Kort notat",{exact:true}).blur();
  await expect.poll(() => state.input()).toMatchObject({ note: "Mitt syntetiske manuelle utkast." });
  await expect(day.getByRole("button", { name: "Tolk og registrer", exact: true })).toBeEnabled();
  await expect(day.getByLabel("Beskriv dagen", { exact: true })).toHaveValue("Uavhengig syntetisk beskrivelse.");
  await expect(day.getByRole("status").filter({hasText:"Utkastet er ikke lagret ennå."})).toBeVisible();
  expect(state.captures()).toBe(0);
});
