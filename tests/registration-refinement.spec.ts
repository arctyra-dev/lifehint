import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";

// Independent synthetic registration fixtures; no real health data or provider calls.
test("registration keeps compact fields visible and sends the selected night to text interpretation", async ({ page }) => {
  let captureInput: unknown;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.slice(5);
    let data: unknown;
    if (endpoint === "session") data = { user: { id: "11111111-1111-4111-8111-111111111111", email: "synthetic@example.test" }, profile: { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk test", timeZone: "Europe/Oslo", isDemo: false, aiConsent: true, autoLog: false }, capabilities: { openai: true, garmin: false, frost: false }, budget: { limitUsd: 10, spentUsd: 0, reservedUsd: 0 } };
    else if (endpoint === "day") data = { date: url.searchParams.get("date"), kind: url.searchParams.get("kind"), entry: null, metrics: [], sleep: null, activities: [], weather: null, moon: null, events: [] };
    else if (endpoint === "places") data = { places: [], stays: [] };
    else if (endpoint === "captures") { captureInput = route.request().postDataJSON(); data = { id: "33333333-3333-4333-8333-333333333333", status: "needs_clarification", items: [], transcript: null, error: null }; }
    else data = {};
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto("/register?date=2026-10-22&kind=night");
  await expect(page.locator("#night").getByLabel("Kort notat")).toBeVisible();await expect(page.getByRole("button", { name: "Lagre natt", exact: true })).toHaveCount(0);
  await expect(page.locator("#night").getByRole("button", { name: "Faktor", exact: true })).toBeVisible();
  await expect(page.locator("#night").getByLabel("Beskriv natten")).toBeVisible();
  await expect(page.getByText("Skriv med egne ord", { exact: true })).toHaveCount(0);
  await page.locator("#night").getByLabel("Beskriv natten").fill("Uavhengig syntetisk nattnotat.");
  await page.locator("#night").getByRole("button", { name: "Fyll ut med KI", exact: true }).click();
  await expect.poll(() => captureInput).toMatchObject({ date: "2026-10-22", kind: "night", mode: "draft" });
  await page.locator("#night").getByLabel("Kort notat", { exact: true }).fill("Ulagret syntetisk utkast");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Forrige dag", exact: true }).click();
  await expect(page.locator("#night").getByLabel("Kort notat", { exact: true })).toHaveValue("Ulagret syntetisk utkast");
  mkdirSync(".local/frontend-refinement-evidence", { recursive: true });
  for (const width of [360, 390, 768, 834, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `.local/frontend-refinement-evidence/register-${width}-${theme}.png`, fullPage: true });
    }
  }
});
