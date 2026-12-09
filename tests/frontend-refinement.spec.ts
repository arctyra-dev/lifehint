import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import type { DashboardView, WeatherDailyPeriod } from "../src/contracts";

// Independent synthetic fixtures, never derived from private records.
const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk skjermtest", timeZone: "Europe/Oslo", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
const date = "2026-10-24";
const source = { provider: "demo" as const, label: "Syntetisk test" };
const period: WeatherDailyPeriod = { timeWindow: { startAt: "2026-10-23T22:00:00Z", endAt: "2026-10-24T10:00:00Z" }, temperatureMin: 6, temperatureMax: 11, precipitationTotal: 1.2, precipitationCoveredHours: 12, expectedHours: 12, maxMeanWindSpeed: 4, meanAirPressure: 1012, meanCloudCover: 55, sampleCount: 12, temporalCoverage: 1 };
const dashboard: DashboardView = { date, profile, entry: { id: "synthetic-entry", date, kind: "day", energy: 3, quality: null, note: "Syntetisk eksempel: En rolig formiddag og en tur ute.", factors: [{ code: "exercise", label: "Tur", value: true }], symptoms: [], rememberedLater: false, revision: 1, createdAt: "2026-10-24T10:00:00Z", updatedAt: "2026-10-24T10:00:00Z", source }, metrics: [
  { code: "sleep_duration", label: "Søvn", value: 27600, unit: "s", date, source },
  { code: "overnight_hrv", label: "HRV om natten", value: 48, unit: "ms", date, source },
  { code: "resting_hr", label: "Hvilepuls", value: 57, unit: "slag/min", date, source },
  { code: "body_battery_wake", label: "Body Battery", value: 76, unit: "", date, source }
], sleep: { id: "synthetic-sleep", nightDate: date, startAt: "2026-10-23T21:30:00Z", endAt: "2026-10-24T05:10:00Z", durationSeconds: 27600, score: 82, deepSeconds: 4500, lightSeconds: 16800, remSeconds: 6300, source }, activities: [{ id: "synthetic-activity", name: "Syntetisk gåtur", type: "walking", startAt: "2026-10-24T08:00:00Z", durationSeconds: 2400, distanceMeters: 3200, source }], recentEvents: [], connections: [], jobs: [], insight: { id: "synthetic-insight", date, title: "Energien er omtrent som vanlig", text: "Syntetisk observasjon: Registreringen ligger nær ditt vanlige nivå de siste ukene.", category: "observation", metrics: [], sourceRefs: [source], coverage: 1, generatedAt: "2026-10-24T10:00:00Z", version: 1, superseded: false, aiGenerated: false }, weather: { date, type: "observed", source: "frost", placeName: "Syntetisk sted", temperature: 8, cloudCover: 55, precipitation: 1.2, windSpeed: 4, airPressure: 1012, coverage: 1, fetchedAt: "2026-10-24T10:00:00Z", label: "Syntetisk vær", timeZone: "Europe/Oslo", dailySummary: { version: 1, date, timeZone: "Europe/Oslo", timeWindow: { startAt: "2026-10-23T22:00:00Z", endAt: "2026-10-24T22:00:00Z" }, segments: [{ placeVersionId: "synthetic-place", placeName: "Syntetisk sted", timeWindow: { startAt: "2026-10-23T22:00:00Z", endAt: "2026-10-24T22:00:00Z" }, measured: period, forecast: { ...period, timeWindow: { startAt: "2026-10-24T10:00:00Z", endAt: "2026-10-24T22:00:00Z" }, precipitationTotal: 0.4 } }] } }, moon: { phase: "full", illuminationPercent: 97, referenceAt: "2026-10-24T10:00:00Z", timeZone: "Europe/Oslo", calculation: "astronomy-engine-2.1.19" } };
test.use({ serviceWorkers: "block" });
async function fixture(page: Page) {
  const requests: string[] = [];
  await page.route("**/api/**", async route => {
    const endpoint = new URL(route.request().url()).pathname.slice(5);
    requests.push(endpoint);
    const data = endpoint === "session" ? { user: { id: profile.userId, email: "synthetic-screen@example.test" }, profile, capabilities: { openai: false, garmin: false, frost: false }, budget: null }
      : endpoint === "day-context" ? {metrics:dashboard.metrics,insight:dashboard.insight,connections:dashboard.connections}
      : endpoint === "day" ? { ...dashboard, kind: new URL(route.request().url()).searchParams.get("kind"), entry: null, events: [] }
      : endpoint === "places" ? {places: [], stays: []}
        : endpoint === "profile" ? { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] }
          : endpoint === "events" ? { events: [] } : {};
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  return requests;
}

async function expectObservation(page: Page) {
  const card = page.getByRole("article", { name: dashboard.insight!.title, exact: true });
  await expect(card.getByRole("heading", { name: dashboard.insight!.title, exact: true })).toBeVisible();
  await expect(card.getByText(dashboard.insight!.text, { exact: true })).toBeVisible();
}

test("section links scroll smoothly on mobile and honor reduced motion", async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/today");
  await expect(page.locator("#day fieldset")).toBeVisible();
  await expect(page.locator("#night fieldset")).toBeVisible();
  await expectObservation(page);
  await expect(page.locator("html")).toHaveCSS("scroll-behavior", "smooth");

  const registration = page.getByRole("navigation", { name: "Gå til registrering" });
  const dayLink = registration.getByRole("link", { name: "Dag", exact: true });
  const positions = await dayLink.evaluate(async link => {
    const section = document.getElementById("day");
    if (!(link instanceof HTMLAnchorElement) || !section) throw new Error("Expected a link to the day section");
    const positions = [window.scrollY];
    link.click();
    const deadline = performance.now() + 3500;
    while (Math.abs(section.getBoundingClientRect().top - 24) > 1 && performance.now() < deadline) {
      positions.push(await new Promise<number>(resolve => requestAnimationFrame(() => resolve(window.scrollY))));
    }
    return positions;
  });
  expect(new Set(positions).size).toBeGreaterThan(2);
  await expect(page).toHaveURL(/#day$/);
  await expect(page.locator("#day")).toBeFocused();
  await expect.poll(() => page.locator("#day").evaluate(element => Math.round(element.getBoundingClientRect().top))).toBe(24);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveCSS("scroll-behavior", "auto");
  const nightLink = registration.getByRole("link", { name: "Natt", exact: true });
  await nightLink.evaluate(link => {
    if (link instanceof HTMLElement) link.focus({ preventScroll: true });
  });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#night$/);
  await expect(page.locator("#night")).toBeFocused();
  await expect.poll(() => page.locator("#night").evaluate(element => Math.round(element.getBoundingClientRect().top))).toBe(24);
});

test("pointer press gives feedback without breaking dialog or keyboard and reduced-motion use", async ({ page }) => {
  await fixture(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/today");
  await expectObservation(page);
  const trigger = page.getByRole("button", { name: "Se grunnlaget", exact: true });
  await expect(trigger).toBeVisible();
  await trigger.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const box = (await trigger.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(200);
  expect(await trigger.evaluate(element => getComputedStyle(element).transform)).not.toBe("none");
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(200);
  expect(await trigger.evaluate(element => getComputedStyle(element).transform)).toBe("none");
  await page.mouse.move(0, 0);
  await page.mouse.up();
});
for (const width of [360, 390, 768, 834, 1024, 1440]) {
  test(`daily view and health form fit ${width}px with system, light and dark themes`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await fixture(page);
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await page.goto("/today");
    const mobile = page.getByRole("navigation", { name: "Mobilmeny" });
    const desktop = page.getByRole("navigation", { name: "Hovedmeny" });
    await expect(width < 1024 ? mobile : desktop).toBeVisible();
    await expect(width < 1024 ? desktop : mobile).toBeHidden();
    await expect(page.getByRole("heading", { name: "Natten til i dag", exact: true })).toBeVisible();
    mkdirSync(".local/frontend-refinement-evidence", { recursive: true });
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator("html")).toHaveClass(new RegExp(theme));
      await expect(page.locator("body")).toHaveCSS("background-image", /radial-gradient/);
      await expect((width < 1024 ? mobile : desktop).getByRole("link", { name: "I dag", exact: true })).toHaveCSS("background-image", /linear-gradient/);
      await expect(page.locator("#day")).toHaveCSS("background-image", /linear-gradient/);
      await expect(page.locator("#night")).toHaveCSS("background-image", /linear-gradient/);
      await expect(page.getByRole("article", { name: dashboard.insight!.title, exact: true })).toHaveCSS("background-image", /linear-gradient/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `.local/frontend-refinement-evidence/today-${width}-${theme}.png`, fullPage: true });
    }
    await page.goto("/health");
    await expect(page.getByRole("tab", { name: "Hendelser", exact: true })).toBeVisible();
    const content = await page.locator(".health-content").boundingBox();
    await page.getByRole("button", { name: "Legg til tilstand", exact: true }).click();
    const healthDialog = page.getByRole("dialog", { name: "Legg til tilstand", exact: true });
    await expect(healthDialog).toBeVisible();
    await expect(healthDialog).toHaveCSS("background-image", /linear-gradient/);
    const dialogBounds = await healthDialog.boundingBox();
    const form = await healthDialog.getByLabel("Navn", { exact: true }).locator("xpath=ancestor::form").boundingBox();
    expect(content).not.toBeNull(); expect(dialogBounds).not.toBeNull(); expect(form).not.toBeNull();
    expect(content!.x).toBeGreaterThanOrEqual(0);
    expect(content!.x + content!.width).toBeLessThanOrEqual(width);
    expect(form!.width).toBeGreaterThan(dialogBounds!.width * 0.8);
    expect(dialogBounds!.x).toBeGreaterThanOrEqual(-1);
    expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `.local/frontend-refinement-evidence/health-${width}-dark.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}


test("desktop zoom reflow, keyboard dialog, reduced motion and bounded navigation", async ({ page, context }) => {
  const requests = await fixture(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  // 720 CSS pixels models the reflow width of 1440px at 200% browser zoom.
  // DPR 2 only makes the evidence 1440 physical pixels; it does not create zoom.
  await page.setViewportSize({ width: 720, height: 500 });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 720, height: 500, deviceScaleFactor: 2, mobile: false });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await page.goto("/today");
  await expectObservation(page);
  const trigger = page.getByRole("button", { name: "Se grunnlaget", exact: true });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(element => getComputedStyle(element).animationName)).toBe("none");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(element => element.getAnimations().every(animation => !(animation.effect instanceof KeyframeEffect) || animation.effect.getKeyframes().every(frame => !frame.transform || frame.transform === "none")))).toBe(true);
  expect(await dialog.evaluate(element => getComputedStyle(element).transitionProperty)).toBe("opacity");
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: ".local/frontend-refinement-evidence/today-desktop-200percent-reflow.png", fullPage: true });
  await page.getByRole("navigation", { name: "Mobilmeny" }).getByRole("link", { name: "Helse", exact: true }).click();
  const healthTrigger = page.getByRole("button", { name: "Legg til tilstand", exact: true });
  await healthTrigger.focus();
  await page.keyboard.press("Enter");
  const healthDialog = page.getByRole("dialog", { name: "Legg til tilstand", exact: true });
  await expect(healthDialog.getByLabel("Navn", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(healthDialog).toBeHidden();
  await expect(healthTrigger).toBeFocused();
  await page.getByRole("navigation", { name: "Mobilmeny" }).getByRole("link", { name: "I dag", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Natten til i dag", exact: true })).toBeVisible();
  await expectObservation(page);
  await page.waitForLoadState("networkidle");
  // Development StrictMode may abort and remount each resource once.
  expect(requests.filter(endpoint => endpoint === "day-context").length).toBeGreaterThanOrEqual(2);
  expect(requests.filter(endpoint => endpoint === "day-context").length).toBeLessThanOrEqual(4);
  for (const endpoint of ["profile"]) {
    expect(requests.filter(item => item === endpoint).length).toBeGreaterThanOrEqual(1);
    expect(requests.filter(item => item === endpoint).length).toBeLessThanOrEqual(2);
  }
  const settledRequests = requests.length;
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(requests).toHaveLength(settledRequests);
  expect(errors).toEqual([]);
});
