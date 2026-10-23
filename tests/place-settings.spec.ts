import { expect, test, type Page } from "@playwright/test";
import type { SessionView } from "../src/contracts";

// Independent synthetic places. No health, weather or other external provider calls.
test.use({ timezoneId: "Europe/Oslo", serviceWorkers: "block" });
const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk stedstest", timeZone: "Europe/Oslo", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
const session: SessionView = { user: { id: profile.userId, email: "synthetic@example.test" }, profile, capabilities: { openai: false, garmin: false, frost: false }, budget: { month: "2026-10", limitUsd: 10, spentUsd: 0, reservedUsd: 0 } };
async function setup(page: Page) {
  const posted: { startAt: string; endAt: string | null }[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const endpoint = new URL(request.url()).pathname.slice(5);
    let data: unknown;
    if (endpoint === "session") data = session;
    else if (endpoint === "places") data = { places: [{ id: "22222222-2222-4222-8222-222222222222", name: "Syntetisk New York", latitude: null, longitude: null, timeZone: "America/New_York", favorite: true, archived: false, version: 1 }], stays: [] };
    else if (endpoint === "stays" && request.method() === "POST") { posted.push(request.postDataJSON()); data = { id: "33333333-3333-4333-8333-333333333333" }; }
    else if (endpoint === "profile") data = { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] };
    else if (endpoint === "connections") data = { connections: [] };
    else if (endpoint === "events") data = { events: [] };
    else return route.fulfill({ status: 503, json: { error: { code: "SYNTHETIC_UNAVAILABLE", message: "Utilgjengelig i syntetisk test." } } });
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto("/me");
  await page.getByRole("combobox", { name: "Sted for opphold" }).click();
  await page.getByRole("option", { name: "Syntetisk New York" }).click();
  return posted;
}
test("stay request uses the selected place time zone instead of the Oslo browser", async ({ page }) => {
  const posted = await setup(page);
  await page.locator("#stay-start").fill("2026-10-20T09:00");
  await page.locator("#stay-end").fill("2026-10-20T17:30");
  await page.getByRole("button", { name: "Bekreft opphold" }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ startAt: "2026-10-20T13:00:00.000Z", endAt: "2026-10-20T21:30:00.000Z" });
});
test("stay rejects a DST gap without sending a request", async ({ page }) => {
  const posted = await setup(page);
  await page.locator("#stay-start").fill("2026-03-08T02:30");
  await page.getByRole("button", { name: "Bekreft opphold" }).click();
  await expect(page.getByText(/finnes ikke i stedets tidssone/)).toBeVisible();
  expect(posted).toHaveLength(0);
});
test("stay requires an explicit choice for repeated DST time", async ({ page }) => {
  const posted = await setup(page);
  await page.locator("#stay-start").fill("2026-11-01T01:30");
  await page.getByRole("button", { name: "Bekreft opphold" }).click();
  await expect(page.getByText(/Klokkeslettet forekommer to ganger/)).toBeVisible();
  expect(posted).toHaveLength(0);
  await page.getByRole("combobox", { name: "Velg tidspunkt for starten" }).click();
  await page.getByRole("option", { name: /Andre gang/ }).click();
  await page.getByRole("button", { name: "Bekreft opphold" }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ startAt: "2026-11-01T06:30:00.000Z", endAt: null });
});

test("a stay may end at an earlier wall time during the repeated hour", async ({ page }) => {
  const posted = await setup(page);
  await page.locator("#stay-start").fill("2026-11-01T01:45");
  await page.locator("#stay-end").fill("2026-11-01T01:30");
  await page.getByRole("combobox", { name: "Velg tidspunkt for starten" }).click();
  await page.getByRole("option", { name: /Første gang/ }).click();
  await page.getByRole("combobox", { name: "Velg tidspunkt for slutten" }).click();
  await page.getByRole("option", { name: /Andre gang/ }).click();
  await page.getByRole("button", { name: "Bekreft opphold" }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ startAt: "2026-11-01T05:45:00.000Z", endAt: "2026-11-01T06:30:00.000Z" });
});
