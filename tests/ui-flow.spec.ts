import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { DailyEntry, EntryInput, SessionView } from "../src/contracts";

// Independent synthetic browser fixtures. These tests never call an AI or health provider.
const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk demo", timeZone: "Europe/Oslo", isDemo: false, mfaEnabled: false, aiConsent: true, autoLog: true };
const session: SessionView = { user: { id: profile.userId, email: "synthetic@example.test" }, profile, capabilities: { openai: true, garmin: false, frost: false }, budget: { month: "2026-10", limitUsd: 10, spentUsd: 0, reservedUsd: 0 } };
test.use({ baseURL: process.env.LIFEHINT_UI_URL ?? "http://localhost:3018", serviceWorkers: "block", launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {} });

async function fixtureApi(page: Page, savedCapture = false) {
  let entry: DailyEntry | null = null;
  let lastInput: EntryInput | null = null;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.slice(5);
    let data: unknown;
    if (endpoint === "session") data = session;
    else if (endpoint === "places") data = { places: [], stays: [] };
    else if (endpoint === "day" && request.method() === "GET") data = { date: url.searchParams.get("date"), kind: url.searchParams.get("kind"), entry, metrics: [], sleep: null, activities: [], weather: null, events: [] };
    else if (endpoint === "day" && request.method() === "PUT") {
      const input = request.postDataJSON() as EntryInput;
      lastInput = input;
      if (input.expectedRevision !== (entry?.revision ?? 0)) return route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Registreringen er endret. Hent den lagrede versjonen." } } });
      entry = { ...input, id: "22222222-2222-4222-8222-222222222222", revision: (entry?.revision ?? 0) + 1, createdAt: "2026-10-23T10:00:00Z", updatedAt: "2026-10-23T10:00:00Z", source: { provider: "demo", label: "Syntetisk test" } };
      data = entry;
    } else if (endpoint === "day/undo") { entry = null; data = { undone: true }; }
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
  return { input: () => lastInput };
}
const evidence = path.join(process.cwd(), ".superpowers/sdd/2026-10-23-lifehint-local-first-draft/ui-evidence");

test("system theme follows the device while explicit light and dark choices persist", async ({ page }) => {
  await fixtureApi(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/me");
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

test("manual day keeps unknown values, saves a receipt and supports undo", async ({ page }) => {
  const state = await fixtureApi(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/register?date=2026-10-22&kind=day");
  await expect(page.getByRole("heading", { name: "Registrer", exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "2 av 5", exact: true }).click();
  await page.getByLabel("Dagsnotat", { exact: true }).fill("Dette er et uavhengig syntetisk testnotat.");
  await page.getByRole("button", { name: "Legg til faktor" }).click();
  await page.getByLabel("Søk etter faktor").fill("Mentalt");
  await page.getByRole("button", { name: "Mentalt stress Dagen" }).click();
  await page.getByRole("button", { name: "Lagre dag", exact: true }).click();
  await expect(page.getByText("Dagen er lagret", { exact: true })).toBeVisible();
  expect(state.input()).toMatchObject({ date: "2026-10-22", kind: "day", energy: 2, quality: null, placeId: null, factors: [{ code: "stress", value: true }], symptoms: [], expectedRevision: 0, rememberedLater: true });
  await mkdir(evidence, { recursive: true });
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(evidence, "register-desktop-light.png"), fullPage: true });
  await page.screenshot({ path: path.join(evidence, "register-desktop-light-viewport.png") });
  await page.getByRole("button", { name: "Angre siste endring" }).click();
  await expect(page.getByLabel("Dagsnotat", { exact: true })).toHaveValue("");
});

test("saving includes a symptom still written in the input", async ({ page }) => {
  const state = await fixtureApi(page);
  await page.goto("/register?date=2026-10-22&kind=day");
  await page.getByLabel("Symptomer", { exact: true }).fill("Syntetisk testsymptom");
  await page.getByRole("button", { name: "Lagre dag", exact: true }).click();
  await expect(page.getByText("Dagen er lagret", { exact: true })).toBeVisible();
  expect(state.input()?.symptoms).toEqual([expect.objectContaining({ label: "Syntetisk testsymptom", severity: null })]);
  await expect(page.getByLabel("Symptomer", { exact: true })).toHaveValue("");
});

test("mobile night and theme remain usable without overflow", async ({ page }) => {
  await fixtureApi(page);
  await page.setViewportSize({ width: 360, height: 900 });
  await page.goto("/register?date=2026-10-22&kind=night");
  await expect(page.getByLabel("Nattnotat")).toBeVisible();
  await page.getByRole("radio", { name: "4 av 5", exact: true }).click();
  await page.getByRole("button", { name: "Lagre natt", exact: true }).click();
  await expect(page.getByText("Natten er lagret", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await mkdir(evidence, { recursive: true });
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(evidence, "register-mobile-light.png"), fullPage: true });
  await page.screenshot({ path: path.join(evidence, "register-mobile-light-viewport.png") });
  await page.getByRole("navigation", { name: "Mobilmeny" }).getByRole("link", { name: "Meg" }).click();
  await page.getByRole("radio", { name: "Mørkt", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.goto("/register?date=2026-10-22&kind=night");
  await expect(page.getByLabel("Nattnotat")).toBeVisible();
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(evidence, "register-mobile-dark.png"), fullPage: true });
  await page.screenshot({ path: path.join(evidence, "register-mobile-dark-viewport.png") });
});

test("typed capture leaves ambiguous facts as drafts with concrete clarification controls", async ({ page }) => {
  await fixtureApi(page);
  await page.goto("/register?date=2026-10-22&kind=day");
  await expect(page.getByLabel("Tekst til registrering")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start opptak", exact: true })).toHaveCount(0);
  await page.getByLabel("Tekst til registrering").fill("Et uavhengig syntetisk notat.");
  await page.getByRole("button", { name: "Tolk og registrer", exact: true }).click();
  await expect(page.getByText("Ikke lagret ennå", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Gjelder dato")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Lagre avklaringer" })).toBeVisible();
  await expect(page.getByText("Foreslått verdi (JSON)")).toHaveCount(0);
});

test("a pristine manual form adopts a saved capture and its revision", async ({ page }) => {
  const state = await fixtureApi(page, true);
  await page.goto("/register?date=2026-10-22&kind=day");
  await expect(page.getByLabel("Dagsnotat", { exact: true })).toHaveValue("");
  await page.getByLabel("Tekst til registrering").fill("Syntetisk test som lagrer en opplysning.");
  await page.getByRole("button", { name: "Tolk og registrer", exact: true }).click();
  await expect(page.getByLabel("Dagsnotat", { exact: true })).toHaveValue("Syntetisk notat lagret fra tekst.");
  await expect(page.getByRole("radio", { name: "4 av 5", exact: true })).toBeChecked();
  await page.getByLabel("Dagsnotat", { exact: true }).fill("Syntetisk notat lagret fra tekst. Manuell tilføyelse.");
  await page.getByRole("button", { name: "Lagre dag", exact: true }).click();
  await expect(page.getByText("Dagen er lagret", { exact: true })).toBeVisible();
  expect(state.input()).toMatchObject({ expectedRevision: 1, energy: 4, note: "Syntetisk notat lagret fra tekst. Manuell tilføyelse." });
});

test("capture updates preserve a dirty draft until an explicit comparison and refresh", async ({ page }) => {
  const state = await fixtureApi(page, true);
  await page.goto("/register?date=2026-10-22&kind=day");
  await page.getByLabel("Dagsnotat", { exact: true }).fill("Mitt uferdige syntetiske utkast.");
  await page.getByRole("radio", { name: "2 av 5", exact: true }).click();
  await page.getByLabel("Tekst til registrering").fill("En separat syntetisk opplysning.");
  await page.getByRole("button", { name: "Tolk og registrer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sammenlign med lagret versjon" })).toBeVisible();
  await expect(page.getByLabel("Dagsnotat", { exact: true })).toHaveValue("Mitt uferdige syntetiske utkast.");
  await expect(page.getByRole("radio", { name: "2 av 5", exact: true })).toBeChecked();
  await expect(page.getByRole("button", { name: "Lagre dag", exact: true })).toBeDisabled();
  expect(state.input()).toBeNull();
  await page.getByRole("button", { name: "Sammenlign med lagret versjon" }).click();
  await expect(page.getByRole("dialog")).toContainText("Mitt uferdige syntetiske utkast.");
  await expect(page.getByRole("dialog")).toContainText("Syntetisk notat lagret fra tekst.");
  await page.getByRole("button", { name: "Behold utkastet", exact: true }).click();
  await expect(page.getByLabel("Dagsnotat", { exact: true })).toHaveValue("Mitt uferdige syntetiske utkast.");
  await page.getByRole("button", { name: "Sammenlign med lagret versjon" }).click();
  await page.getByRole("button", { name: "Last inn lagret versjon", exact: true }).click();
  await expect(page.getByLabel("Dagsnotat", { exact: true })).toHaveValue("Syntetisk notat lagret fra tekst.");
  await expect(page.getByRole("radio", { name: "4 av 5", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Lagre dag", exact: true }).click();
  await expect(page.getByText("Dagen er lagret", { exact: true })).toBeVisible();
  expect(state.input()).toMatchObject({ expectedRevision: 1, energy: 4 });
});
