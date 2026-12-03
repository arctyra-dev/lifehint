import { expect, test } from "@playwright/test";

for (const mobile of [true, false]) test(`navigation gives feedback while a route response is delayed (${mobile ? "mobile" : "desktop"})`, async ({ page }) => {
  await page.route("**/api/**", async route => {
    const endpoint = new URL(route.request().url()).pathname.slice(5);
    const data = endpoint === "session"
      ? { user: { id: "11111111-1111-4111-8111-111111111111" }, profile: { displayName: "Syntetisk", timeZone: "Europe/Oslo", isDemo: true }, capabilities: {} }
      : endpoint === "history" ? { days: [] }
      : endpoint === "workout-programs" ? { programs: [] }
      : endpoint === "workout-templates" ? { templates: [] } : {};
    await route.fulfill({ json: { data } });
  });
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto("/history");
  const navigation = page.getByRole("navigation", { name: mobile ? "Mobilmeny" : "Hovedmeny" });
  await expect(navigation).toBeVisible();
  let release!: () => void;
  let started = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/training**", async route => {
    if (route.request().headers().rsc === "1") { started = true; await gate; }
    await route.continue();
  });
  try {
    await navigation.getByRole("link", { name: "Trening", exact: true }).click();
    await expect.poll(() => started).toBe(true);
    await expect(navigation.getByRole("status")).toHaveText("Åpner Trening …");
  } finally {
    release();
  }
  await expect(page.getByRole("heading", { name: "Trening", exact: true })).toBeVisible();
});
