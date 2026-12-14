import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import type { DashboardView, DayView, MoonView, UserProfile, WeatherView } from "../src/contracts";

// All data is independent synthetic context; no Auth, DB, weather or astronomy
// provider is called. The UI must describe supplied values without reinterpretation.
test.use({ serviceWorkers: "block" });
const date = "2026-10-23";
const profile: UserProfile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk værtest", timeZone: "Pacific/Kiritimati", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
const moon: MoonView = { phase: "full", illuminationPercent: 98.7, referenceAt: "2026-10-22T22:00:00Z", timeZone: "Pacific/Kiritimati", calculation: "astronomy-engine-2.1.19" };
const weather: WeatherView = { type: "forecast", source: "met", placeName: "Syntetisk sted", date, temperature: 8, cloudCover: 70, precipitation: 0, windSpeed: 2, airPressure: 1008.3, coverage: 1, fetchedAt: "2026-10-23T06:00:00Z", label: "Syntetisk værvarsel", timeZone: profile.timeZone };

async function fixture(page: Page, input: { weather: WeatherView | null; moon?: MoonView | null; nightWeather?: WeatherView | null }) {
  await page.clock.install({ time: new Date("2026-10-23T08:00:00Z") });
  const day: DayView = { date, kind: "day", entry: null, metrics: [], sleep: null, activities: [], events: [], ...input };
  const dashboard: DashboardView = { date, profile, entry: null, metrics: [], sleep: null, activities: [], recentEvents: [], connections: [], jobs: [], insight: null, ...input };
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.slice(5);
    const data = endpoint === "session" ? { user: { id: profile.userId, email: "synthetic-weather@example.test" }, profile, capabilities: { openai: false, garmin: false, frost: false }, budget: null }
      : endpoint === "day-context" ? {metrics:[],insight:dashboard.insight,connections:dashboard.connections}
        : endpoint === "day" ? { ...day, kind: url.searchParams.get("kind") ?? "day", weather: url.searchParams.get("kind") === "night" ? input.nightWeather ?? null : input.weather }
          : endpoint === "history" ? { days: [day] }
            : endpoint === "places" ? { places: [], stays: [] } : {};
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
}

test("today picks up delayed default weather without saving a place", async ({ page }) => {
  await fixture(page, { weather: null, moon });
  const writes: string[] = [];
  let reads = 0;
  await page.route("**/api/day?**", async route => {
    const request = route.request();
    if (request.method() !== "GET") writes.push(request.method());
    const kind = new URL(request.url()).searchParams.get("kind");
    if (kind !== "day") return route.fallback();
    await route.fulfill({ json: { data: {
      date, kind, entry: null, metrics: [], sleep: null, activities: [], events: [],
      registrationContext: { source: "default", placeId: "synthetic", placeVersionId: "synthetic-v1", timeZone: profile.timeZone },
      weather: ++reads > 1 ? weather : null,
    } } });
  });
  await page.goto("/today");
  const day = page.locator("#day");
  await expect(day.getByRole("button", { name: "Faktor", exact: true })).toBeVisible();
  await page.clock.fastForward(5000);
  await day.getByText("Vær og omgivelser", { exact: true }).click();
  await expect(day.getByText("1008,3 hPa", { exact: true })).toBeVisible();
  expect(writes).toEqual([]);
});

test("weather separates sea-level pressure, calculated lunar illumination and local reference date", async ({ page }) => {
  await fixture(page, { weather, moon });
  await page.goto("/today");
  await page.locator("#day").getByText("Vær og omgivelser", { exact: true }).click();
  if (await page.getByText("Månefase", { exact: true }).count()) await page.getByText("Månefase", { exact: true }).click();
  await expect(page.locator("#day").getByText("Lufttrykk (havnivå)", { exact: true })).toBeVisible();
  await expect(page.locator("#day").getByText("1008,3 hPa", { exact: true })).toBeVisible();
  await expect(page.locator("#day").getByText("Værvarsel", { exact: true })).toBeVisible();
  await expect(page.getByText("Fullmåne · 98,7 % belyst", { exact: true })).toBeVisible();
  await page.getByText("Om måneberegningen", { exact: true }).click();
  await expect(page.getByText("Beregnet for 23. oktober 2026 kl. 12:00 (Pacific/Kiritimati).", { exact: true })).toBeVisible();
  await page.locator("#day").getByText("Om målingen og kilden", { exact: true }).click();

  await expect(page.getByText("Beregnet for 22. oktober 2026", { exact: false })).toHaveCount(0);
  await expect(page.locator("#day").getByText("5 av 5 væropplysninger tilgjengelige", { exact: false })).toBeVisible();
  const evidence = ".local/weather-ui-evidence";
  mkdirSync(evidence, { recursive: true });
  for (const size of [{ width: 1440, height: 1000, label: "desktop" }, { width: 360, height: 900, label: "mobile" }]) {
    await page.setViewportSize(size);
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator("html")).toHaveClass(new RegExp(theme));
      await page.locator("#day").getByText("Vær og omgivelser", { exact: true }).evaluate((title) => title.scrollIntoView({ block: "start" }));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `${evidence}/weather-${size.label}-${theme}.png` });
    }
  }
});

test("older snapshots without pressure show missing rather than zero", async ({ page }) => {
  const { airPressure: _omitted, ...legacy } = weather;
  void _omitted;
  await fixture(page, { weather: { ...legacy, type: "observed", source: "frost" }, moon: null });
  await page.goto("/today");
  await page.locator("#day").getByText("Vær og omgivelser", { exact: true }).click();
  if (await page.getByText("Månefase", { exact: true }).count()) await page.getByText("Månefase", { exact: true }).click();
  const pressure = page.locator("#day").getByText("Lufttrykk (havnivå)", { exact: true }).locator("..");
  await expect(pressure).toContainText("Mangler");
  await expect(pressure).not.toContainText("0 hPa");
  await expect(page.locator("#day").getByText("Målt vær", { exact: true })).toBeVisible();
  await page.locator("#day").getByText("Om målingen og kilden", { exact: true }).click();
  await expect(page.locator("#day").getByText("4 av 5 væropplysninger tilgjengelige", { exact: false })).toBeVisible();
});

test("calculated moon remains visible without weather on Today, Register and History", async ({ page }) => {
  await fixture(page, { weather: null, moon: { ...moon, phase: "new", illuminationPercent: 0 } });
  await page.goto("/today");
  await page.locator("#day").getByText("Vær og omgivelser", { exact: true }).click();
  if (await page.getByText("Månefase", { exact: true }).count()) await page.getByText("Månefase", { exact: true }).click();
  await expect(page.getByText("Ingen værdata", { exact: true })).toBeVisible();
  await expect(page.getByText("Nymåne · 0 % belyst", { exact: true })).toBeVisible();

  await page.goto(`/register?date=${date}&kind=night`);
  await page.getByText("Månefase", { exact: true }).click();
  await expect(page.getByText("Nymåne · 0 % belyst", { exact: true })).toBeVisible();

  await page.goto(`/history/${date}`);
  await page.getByText("Månefase", { exact: true }).click();
  await expect(page.getByText("Nymåne · 0 % belyst", { exact: true })).toBeVisible();
});


test("night and day retain weather for their separate places", async ({ page }) => {
  await fixture(page, { weather: { ...weather, placeName: "Syntetisk dagsted" }, nightWeather: { ...weather, placeName: "Syntetisk nattsted", airPressure: 995 }, moon });
  await page.goto(`/history/${date}`);
  const night = page.locator("#night"), day = page.locator("#day");
  await night.getByText("Vær og omgivelser", { exact: true }).click();
  await day.getByText("Vær og omgivelser", { exact: true }).click();
  await expect(night.getByText("Syntetisk nattsted", { exact: false })).toBeVisible();
  await expect(night.getByText("995 hPa", { exact: true })).toBeVisible();
  await expect(day.getByText("Syntetisk dagsted", { exact: false })).toBeVisible();
  await expect(day.getByText("1008,3 hPa", { exact: true })).toBeVisible();
  await expect(night.getByText("Fullmåne · 98,7 % belyst", { exact: true })).toBeVisible();
});
