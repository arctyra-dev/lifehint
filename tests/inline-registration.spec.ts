import { test, expect, type Page } from "@playwright/test";

// Independent synthetic fixtures; no private data or provider calls.
const placeId = "22222222-2222-4222-8222-222222222222";
const versionId = "33333333-3333-4333-8333-333333333333";
for (const nativeNavigation of [true, false]) {
test(`inline drafts, default selection and ${nativeNavigation ? "native" : "fallback"} browser back protection`, async ({ page }) => {
  if (!nativeNavigation) await page.addInitScript(() => { Object.defineProperty(window, "navigation", { value: undefined, configurable: true }); });
  const writes: Record<string, unknown>[] = [];
  const saved: Record<string, unknown> = {};
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url()); const endpoint = url.pathname.slice(5);
    const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk test", timeZone: "Europe/Oslo", isDemo: false, aiConsent: false, autoLog: false };
    let data: unknown = {};
    if (endpoint === "session") data = { user: { id: profile.userId }, profile, capabilities: {} };
    if (endpoint === "places") data = { places: [{ id: placeId, name: "Syntetisk hjem", timeZone: "Europe/Oslo", favorite: true, archived: false, isDefault: true }], stays: [] };
    if (endpoint === "day" && route.request().method() === "GET") data = { date: url.searchParams.get("date"), kind: url.searchParams.get("kind"), entry: saved[`${url.searchParams.get("date")}:${url.searchParams.get("kind")}`] ?? null, metrics: [], sleep: null, activities: [], weather: null, moon: null, events: [], registrationContext: { placeId, placeVersionId: versionId, timeZone: "Europe/Oslo", timeZoneSource: "place", source: "default" } };
    if (endpoint === "day" && route.request().method() === "PUT") { const input = route.request().postDataJSON(); writes.push(input); const previous = saved[`${input.date}:${input.kind}`] as { revision: number } | undefined; data = { ...input, id: "44444444-4444-4444-8444-444444444444", revision: (previous?.revision ?? 0) + 1, source: { provider: "manual" }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; saved[`${input.date}:${input.kind}`] = data; }
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto("/history/2026-10-22");
  const night = page.getByRole("region", { name: "Natten til denne dagen", exact: true });
  const day = page.getByRole("region", { name: "Denne dagen", exact: true });
  await expect(night.getByRole("button", { name: "Faktor", exact: true })).toBeVisible();
  await expect(day.getByRole("button", { name: "Sykdomssymptom", exact: true })).toBeVisible();
  await expect(day.getByRole("button", { name: /^Syntetisk hjem · endre sted for dagen$/ })).toBeVisible();
  expect(writes).toEqual([]);
  await day.getByLabel("Kort notat").fill("Ulagret syntetisk dag");
  await night.getByLabel("Kort notat").fill("Syntetisk natt");
  await night.focus();
  await expect(night.getByRole("status")).toContainText("Lagret");
  await expect(day.getByLabel("Kort notat")).toHaveValue("Ulagret syntetisk dag");
  expect(writes).toHaveLength(2);
  expect(writes.find(write => write.kind === "night")).toMatchObject({ kind: "night", placeId, placeVersionId: versionId });
  await day.getByLabel("Kort notat").fill("Nytt ulagret syntetisk dagutkast");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("link", { name: "Tilbake til dagboken" }).evaluate(node => (node as HTMLAnchorElement).click());
  await expect(day.getByLabel("Kort notat")).toHaveValue("Nytt ulagret syntetisk dagutkast");
  const ids = await page.locator("[id]").evaluateAll(nodes => nodes.map(node => node.id));
  expect(new Set(ids).size).toBe(ids.length);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("link", { name: "Forrige dag", exact: true }).evaluate(node => (node as HTMLAnchorElement).click());
  await expect(page).toHaveURL(/history\/2026-10-21/);
  await page.locator("#night").getByLabel("Kort notat").fill("Ulagret på forrige dato");
  await expect(page.locator("#night").getByRole("status")).toContainText("ikke lagret");
  page.once("dialog", dialog => dialog.dismiss());
  await page.evaluate(() => window.history.back());
  await expect(page).toHaveURL(/history\/2026-10-21/);
  await expect(page.locator("#night").getByLabel("Kort notat")).toHaveValue("Ulagret på forrige dato");
  page.once("dialog", dialog => dialog.accept());
  await page.evaluate(() => window.history.back());
  await expect(page).toHaveURL(/history\/2026-10-22/);

});

}

async function emptyJournal(page: Page, ambiguous = false) {
  const saved: Record<string, unknown> = {};
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url()); const endpoint = url.pathname.slice(5);
    const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk test", timeZone: "Europe/Oslo", isDemo: false, aiConsent: true, autoLog: false };
    const input = endpoint === "day" && route.request().method() === "PUT" ? route.request().postDataJSON() : null;
    if (input) saved[`${input.date}:${input.kind}`] = { ...input, id: "44444444-4444-4444-8444-444444444444", revision: 1, timeZone: "Europe/Oslo", source: { provider: "manual" }, updatedAt: "2026-10-24T10:00:00Z", createdAt: "2026-10-24T10:00:00Z" };
    const data = input ? saved[`${input.date}:${input.kind}`] : endpoint === "session" ? { user: { id: profile.userId }, profile, capabilities: { openai: true } }
      : endpoint === "places" ? { places: [], stays: [] }
      : endpoint === "dashboard" ? { metrics: [], connections: [], insight: null }
      : endpoint === "day" ? { date: url.searchParams.get("date"), kind: url.searchParams.get("kind"), entry: saved[`${url.searchParams.get("date")}:${url.searchParams.get("kind")}`] ?? null, metrics: [], sleep: null, activities: [], weather: null, moon: null, events: [], registrationContext: { placeId: null, placeVersionId: null, timeZone: "Europe/Oslo", timeZoneSource: "profile", source: ambiguous ? "ambiguous" : "unknown" } }
      : {};
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
}

test("midnight keeps an unfinished registration on its original date until confirmed", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-10-24T21:59:00Z") });
  await page.clock.pauseAt(new Date("2026-10-24T21:59:50Z"));
  await emptyJournal(page);
  await page.goto("/today");
  await page.locator("#day").getByLabel("Kort notat").fill("Syntetisk utkast før midnatt");
  await page.clock.fastForward(70_000);
  await expect(page.getByRole("heading", { name: "24. oktober", exact: true })).toBeVisible();
  await expect(page.locator("#day").getByLabel("Kort notat")).toHaveValue("Syntetisk utkast før midnatt");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Bytt til i dag", exact: true }).evaluate(node => (node as HTMLButtonElement).click());
  await expect(page.locator("#day").getByLabel("Kort notat")).toHaveValue("Syntetisk utkast før midnatt");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Bytt til i dag", exact: true }).evaluate(node => (node as HTMLButtonElement).click());
  await expect(page.getByRole("heading", { name: "25. oktober", exact: true })).toBeVisible();
  await expect(page.locator("#day").getByLabel("Kort notat")).toHaveValue("");
});

test("conflicting stays require explicit place confirmation before manual or text saving", async ({ page }) => {
  await emptyJournal(page, true);
  await page.goto("/history/2026-10-22");
  const day = page.locator("#day");
  await expect(day.getByRole("status").filter({ hasText: "Velg sted før registreringen" })).toBeVisible();
  await expect(day.getByLabel("Beskriv dagen", { exact: true })).toBeVisible();
  await day.getByLabel("Beskriv dagen").fill("Syntetisk test");
  await expect(day.getByRole("button", { name: "Fyll ut med KI", exact: true })).toBeDisabled();
  await day.getByRole("button", { name: /endre sted for dagen$/ }).click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Velg sted", exact: true }).click();
  const savePlace = page.waitForResponse(response => new URL(response.url()).pathname === "/api/day" && response.request().method() === "PUT");
  await page.getByRole("option", { name: "Sted ikke oppgitt", exact: true }).click();
  const response = await savePlace;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({ date: "2026-10-22", kind: "day", placeId: null });
  await expect(day.getByLabel("Beskriv dagen")).toHaveValue("Syntetisk test");
  await expect(day.getByRole("status")).toContainText("Utkastet er ikke lagret ennå.");
  await expect(day.getByRole("button", { name: "Fyll ut med KI", exact: true })).toBeEnabled();
});
