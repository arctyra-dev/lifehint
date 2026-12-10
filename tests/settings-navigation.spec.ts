import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 320, height: 720 } });

async function settingsFixture(page: Page) {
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
  return { profileWrites: () => profileWrites, exportRequests: () => exportRequests };
}

test("settings sections support keyboard navigation and preserve protected controls", async ({ page }) => {
  const fixture = await settingsFixture(page);
  await page.goto("/settings");
  const disclosure = page.getByRole("button", { name: "Profil og utseende", exact: true });
  const connections = page.getByRole("button", { name: "Garmin", exact: true });
  const privacy = page.getByRole("button", { name: "KI og personvern", exact: true });
  const app = page.getByRole("button", { name: "LifeHint som app", exact: true });
  const data = page.getByRole("button", { name: "Dine data", exact: true });
  for (const group of [disclosure, connections, privacy, app, data]) await expect(group).toHaveAttribute("aria-expanded", "false");
  await disclosure.press("Enter");
  await expect(page.getByText("Et langt syntetisk stedsnavn med mange ord for å kontrollere visningen på en smal skjerm", { exact: true })).toBeVisible();
  const name = page.getByLabel("Navn", { exact: true });
  await name.fill("Syntetisk profilutkast");
  await connections.press("Enter");
  await expect(connections).toBeFocused();
  await expect(page.getByText("Syntetisk tilkoblingsfeil")).toBeVisible();
  await expect(page.getByRole("button", { name: "Hent vær", exact: true })).toHaveCount(0);
  await page.evaluate(() => { window.location.hash = "personvern-og-sikkerhet"; });
  await expect(privacy).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Tillat KI-forklaringer")).not.toBeChecked();
  await expect(page.getByText("Forbruk denne måneden", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sett opp autentiseringsapp" })).toHaveCount(0);
  await expect(page.getByLabel("Lagre tydelige opplysninger fra tekst automatisk")).toHaveCount(0);
  await expect(name).toHaveValue("Syntetisk profilutkast");
  await disclosure.press("Space");
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(name).toBeHidden();
  await expect(page.getByLabel("Tillat KI-forklaringer")).toBeVisible();
  await disclosure.press("Space");
  await expect(name).toHaveValue("Syntetisk profilutkast");
  expect(fixture.profileWrites()).toBe(0);
  await data.click();
  await page.getByRole("button", { name: "Eksporter mine data" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Eksport krever en nylig innlogging." })).toBeVisible();
  expect(fixture.exportRequests()).toBe(1);
  await page.getByRole("button", { name: "Slett konto", exact: true }).click();
  await expect(page.getByRole("button", { name: "Slett kontoen permanent" })).toBeDisabled();
  await expect(page.getByLabel("Skriv DELETE for å bekrefte")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("desktop settings links reveal and focus their sections", async ({ page }) => {
  await settingsFixture(page);
  await page.setViewportSize({ width: 1039, height: 850 });
  await page.goto("/settings");
  const menu = page.getByRole("list", { name: "Innstillingsseksjoner" });
  await expect(menu.getByRole("link")).toHaveCount(5);
  const app = menu.getByRole("link", { name: "LifeHint som app" });
  await app.press("Enter");
  await expect(page).toHaveURL(/#lifehint-som-app$/);
  await expect(app).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("button", { name: "LifeHint som app", exact: true })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("heading", { name: "LifeHint som app", exact: true })).toBeFocused();
  await page.reload();
  await expect(page.getByRole("button", { name: "LifeHint som app", exact: true })).toHaveAttribute("aria-expanded", "true");
});

test("profile cards pack into columns on desktop and follow reading order on mobile", async ({ page }, testInfo) => {
  await settingsFixture(page);
  await page.setViewportSize({ width: 1254, height: 960 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Profil og utseende", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Navn", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Legg til sted", exact: true })).toBeVisible();

  const card = (name: string) => page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name, exact: true }),
  });
  const profile = card("Min profil");
  const appearance = card("Utseende");
  const places = card("Steder");
  const desktop = await Promise.all([profile.boundingBox(), appearance.boundingBox(), places.boundingBox()]);
  const [desktopProfile, desktopAppearance, desktopPlaces] = desktop;
  if (!desktopProfile || !desktopAppearance || !desktopPlaces) throw new Error("Expected three visible settings cards.");
  expect(desktopProfile.y).toBeCloseTo(desktopAppearance.y);
  expect(desktopAppearance.x).toBeGreaterThan(desktopProfile.x + desktopProfile.width);
  expect(desktopPlaces.x).toBeCloseTo(desktopAppearance.x);
  expect(desktopPlaces.y).toBeCloseTo(desktopAppearance.y + desktopAppearance.height + 22);
  await page.screenshot({ path: testInfo.outputPath("settings-desktop-dark.png") });

  await page.setViewportSize({ width: 320, height: 760 });
  await page.emulateMedia({ colorScheme: "light" });
  const [mobileProfile, mobileAppearance, mobilePlaces] = await Promise.all([profile.boundingBox(), appearance.boundingBox(), places.boundingBox()]);
  if (!mobileProfile || !mobileAppearance || !mobilePlaces) throw new Error("Expected three visible mobile settings cards.");
  expect(mobileAppearance.x).toBeCloseTo(mobileProfile.x);
  expect(mobilePlaces.x).toBeCloseTo(mobileProfile.x);
  expect(mobileAppearance.y).toBeGreaterThan(mobileProfile.y + mobileProfile.height);
  expect(mobilePlaces.y).toBeGreaterThan(mobileAppearance.y + mobileAppearance.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("settings-mobile-light.png"), fullPage: true });
});
