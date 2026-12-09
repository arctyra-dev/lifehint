import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import type { Place, SessionView } from "../src/contracts";
// Independent synthetic aliases and public geographic test points; no live provider calls.
test.use({ timezoneId: "Europe/Oslo", serviceWorkers: "block" });
const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk stedstest", timeZone: "Europe/Oslo", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
const session: SessionView = { user: { id: profile.userId, email: "synthetic@example.test" }, profile, capabilities: { openai: false, garmin: false, frost: false }, budget: { month: "2026-10", limitUsd: 10, spentUsd: 0, reservedUsd: 0 } };
async function setup(page: Page, withMapboxPlace = false) {
  const requests: { endpoint: string; body: Record<string, unknown> }[] = [];
  const searches: string[] = [];
  const places: Place[] = [{ id: "22222222-2222-4222-8222-222222222222", name: "Syntetisk sted", latitude: null, longitude: null, timeZone: "Europe/Oslo", favorite: true, archived: false, version: 1 }];
  if (withMapboxPlace) Object.assign(places[0], { latitude: 59.91, longitude: 10.75, geocoding: { provider: "mapbox", featureId: "synthetic-legacy-mapbox", address: "Oslo, Norge" } });
  await page.route("**/api/**", async (route) => {
    const request = route.request(); const endpoint = new URL(request.url()).pathname.slice(5); let data: unknown;
    if (endpoint === "session") data = session;
    else if (endpoint === "places/search") { searches.push(request.postDataJSON().query); data = { results: [{ provider: "photon", featureId: "R:123456789", address: "Oslo, Norge", latitude: 59.91, longitude: 10.75, timeZone: "Europe/Oslo" }] }; }
    else if (endpoint === "places/preview") return route.fulfill({ status: 503, json: { error: { code: "SYNTHETIC_UNAVAILABLE", message: "Kart utilgjengelig i test." } } });
    else if (endpoint === "places" && request.method() === "GET") data = { places, stays: [] };
    else if (endpoint === "places" || endpoint.startsWith("places/")) { const body = request.postDataJSON(); requests.push({ endpoint, body }); if (endpoint !== "places") Object.assign(places[0], body); data = places[0]; }
    else if (endpoint === "profile") data = { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] };
    else if (endpoint === "connections") data = { connections: [] };
    else if (endpoint === "events") data = { events: [] };
    else return route.fulfill({ status: 503, json: { error: { code: "SYNTHETIC_UNAVAILABLE", message: "Utilgjengelig i syntetisk test." } } });
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Profil og utseende", exact: true }).click();
  await expect(page.getByText("Syntetisk sted", { exact: true })).toBeVisible();
  return { requests, searches };
}
test("settings administer places without stay or coordinate fields", async ({ page }) => {
  await setup(page);
  await expect(page.getByRole("button", { name: "Bekreft opphold" })).toHaveCount(0);
  await page.getByRole("button", { name: "Legg til sted" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Søk etter sted")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "OpenStreetMap-bidragsytere" })).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  await expect(dialog.getByLabel("Breddegrad")).toHaveCount(0);
  await expect(dialog.getByLabel("Tidssone", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Lagre sted" })).toBeDisabled();
  await page.keyboard.press("Escape");
  mkdirSync(".local/photon-evidence", { recursive: true });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    for (const theme of ["System", "Lyst", "Mørkt"] as const) {
      await page.emulateMedia({ colorScheme: theme === "Mørkt" ? "light" : "dark", reducedMotion: "reduce" });
      await page.getByText(theme, { exact: true }).click();
      await expect(page.locator("html")).toHaveClass(new RegExp(theme === "Lyst" ? "light" : "dark"));
      await page.getByRole("button", { name: "Legg til sted" }).click();
      await expect(dialog.getByRole("link", { name: "OpenStreetMap-bidragsytere" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `.local/photon-evidence/place-${width}-${theme}.png`, animations: "disabled" });
      await page.keyboard.press("Escape");
    }
  }
});
test("search needs three characters and selecting a result saves coordinates and alias", async ({ page }) => {
  const { requests, searches } = await setup(page);
  await page.getByRole("button", { name: "Legg til sted" }).click();
  const dialog = page.getByRole("dialog"); const search = dialog.getByLabel("Søk etter sted");
  await search.fill("Os"); await page.waitForTimeout(400); expect(searches).toHaveLength(0);
  await search.fill("Oslo"); await dialog.getByRole("option", { name: "Oslo, Norge" }).click();
  await dialog.getByLabel("Navn").fill("Syntetisk favoritt");
  await dialog.getByRole("button", { name: "Lagre sted" }).click();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].body).toMatchObject({ name: "Syntetisk favoritt", latitude: 59.91, longitude: 10.75, favorite: true, geocoding: { provider: "photon", featureId: "R:123456789", address: "Oslo, Norge" } });
});
test("default switch is independent of favorite and legacy aliases can be edited", async ({ page }) => {
  const { requests } = await setup(page);
  await page.getByRole("switch", { name: "Bruk Syntetisk sted som standardsted" }).click();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].body).toEqual({ isDefault: true });
  await page.getByRole("button", { name: "Rediger", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Navn").fill("Syntetisk nytt navn");
  await dialog.getByRole("button", { name: "Lagre sted" }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1].body).toMatchObject({ name: "Syntetisk nytt navn", favorite: true, latitude: null, longitude: null });
});

test("editing a saved Mapbox place preserves its original provenance without searching again", async ({ page }) => {
  const { requests, searches } = await setup(page, true);
  await page.getByRole("button", { name: "Rediger", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Navn").fill("Syntetisk nytt navn");
  await dialog.getByRole("button", { name: "Lagre sted" }).click();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].body).toMatchObject({ name: "Syntetisk nytt navn", latitude: 59.91, longitude: 10.75, geocoding: { provider: "mapbox", featureId: "synthetic-legacy-mapbox", address: "Oslo, Norge" } });
  expect(searches).toEqual([]);
});
