import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 320, height: 720 } });

test("settings sections support keyboard navigation and preserve protected controls", async ({ page }) => {
  const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk", timeZone: "Europe/Oslo", isDemo: false, mfaEnabled: false, aiConsent: false, autoLog: false };
  let profileWrites = 0;
  let exportRequests = 0;
  await page.route("**/api/**", async (route) => {
    const endpoint = new URL(route.request().url()).pathname.slice(5);
    if (endpoint === "export") {
      exportRequests++;
      return route.fulfill({ status: 403, json: { error: { message: "Eksport krever en nylig innlogging." } } });
    }
    if (endpoint === "profile" && route.request().method() !== "GET") profileWrites++;
    const data = endpoint === "session" ? { user: { id: profile.userId, email: "synthetic@example.test" }, profile, capabilities: { openai: false, garmin: false, frost: false }, budget: null }
      : endpoint === "profile" ? { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] }
      : endpoint === "places" ? { places: [{ id: "22222222-2222-4222-8222-222222222222", name: "Et langt syntetisk stedsnavn med mange ord for å kontrollere visningen på en smal skjerm", latitude: null, longitude: null, timeZone: "Europe/Oslo", favorite: true, archived: false, version: 1 }], stays: [] }
      : endpoint === "connections" ? { connections: [{ provider: "garmin", status: "error", lastSyncedAt: null, error: "Syntetisk tilkoblingsfeil" }] }
      : { events: [] };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/settings");
  const disclosure = page.getByRole("button", { name: "Profil og utseende", exact: true });
  const connections = page.getByRole("button", { name: "Tilkoblinger", exact: true });
  const privacy = page.getByRole("button", { name: "Personvern og sikkerhet", exact: true });
  const data = page.getByRole("button", { name: "Dine data", exact: true });
  for (const group of [disclosure, connections, privacy, data]) await expect(group).toHaveAttribute("aria-expanded", "false");
  await disclosure.press("Enter");
  await expect(page.getByText("Et langt syntetisk stedsnavn med mange ord for å kontrollere visningen på en smal skjerm", { exact: true })).toBeVisible();
  const name = page.getByLabel("Navn", { exact: true });
  await name.fill("Syntetisk profilutkast");
  await connections.press("Enter");
  await expect(connections).toBeFocused();
  await expect(page.getByText("Syntetisk tilkoblingsfeil")).toBeVisible();
  await page.evaluate(() => { window.location.hash = "personvern-og-sikkerhet"; });
  await expect(privacy).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Tillat KI-forklaringer")).not.toBeChecked();
  await expect(page.getByLabel("Lagre tydelige opplysninger fra tekst automatisk")).toHaveCount(0);
  await expect(name).toHaveValue("Syntetisk profilutkast");
  await disclosure.press("Space");
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(name).toBeHidden();
  await expect(page.getByLabel("Tillat KI-forklaringer")).toBeVisible();
  await disclosure.press("Space");
  await expect(name).toHaveValue("Syntetisk profilutkast");
  expect(profileWrites).toBe(0);
  await data.click();
  await page.getByRole("button", { name: "Eksporter mine data" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Eksport krever en nylig innlogging." })).toBeVisible();
  expect(exportRequests).toBe(1);
  await page.getByRole("button", { name: "Slett konto", exact: true }).click();
  await expect(page.getByRole("button", { name: "Slett kontoen permanent" })).toBeDisabled();
  await expect(page.getByLabel("Skriv DELETE for å bekrefte")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
