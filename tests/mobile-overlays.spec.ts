import { expect, test, type Locator, type Page } from "@playwright/test";

// Independent synthetic UI data. No health imports, databases or provider calls.
const syntheticProfile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk drawertest", timeZone: "Europe/Oslo", isDemo: false, aiConsent: false, autoLog: false, mfaEnabled: false };
async function syntheticApi(page: Page) {
  const writes: string[] = [];
  await page.route("**/api/**", async route => {
    const request = route.request(); const url = new URL(request.url()); const endpoint = url.pathname.slice(5);
    if (!["GET", "HEAD"].includes(request.method())) writes.push(endpoint);
    const data = endpoint === "session" ? { user: { id: syntheticProfile.userId }, profile: syntheticProfile, capabilities: {} }
      : endpoint === "profile" ? { profile: syntheticProfile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] }
        : endpoint === "events" ? { events: [] }
          : endpoint === "places" ? { places: [{ id: "22222222-2222-4222-8222-222222222222", name: "Syntetisk sted", timeZone: "Europe/Oslo", favorite: true, archived: false, version: 1 }], stays: [] }
            : endpoint === "day" ? { date: url.searchParams.get("date"), kind: url.searchParams.get("kind"), entry: null, metrics: [], sleep: null, activities: [], weather: null, moon: null, events: [], registrationContext: { placeId: null, placeVersionId: null, timeZone: "Europe/Oslo", timeZoneSource: "profile", source: "unknown" } }
              : {};
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  return writes;
}
async function expectBottomDrawer(page: Page, dialog: Locator) {
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-slot="dialog-drawer-handle"]')).toBeVisible();
  await expect(dialog).toHaveCSS("bottom", "0px");
  await expect(dialog).toHaveCSS("overflow-y", "auto");
  const initialBounds = await dialog.boundingBox();
  await expect.poll(async () => {
    const box = await dialog.boundingBox(); const viewport = page.viewportSize()!;
    return !!box && box.y >= 0 && Math.abs(box.x) <= 1 && Math.abs(box.width - viewport.width) <= 1 && Math.abs(box.y + box.height - viewport.height) <= 1;
  }, { message: `Drawer must remain inside viewport: ${JSON.stringify(initialBounds)}` }).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
async function expectFocusInside(dialog: Locator) {
  await expect.poll(() => dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
}

test("mobile drawer keeps one health form through resize, themes and dirty dismissal", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  const writes = await syntheticApi(page); await page.goto("/health");
  await page.getByRole("tab", { name: "Medisiner og tilskudd", exact: true }).click();
  const trigger = page.getByRole("button", { name: "Legg til medisin", exact: true });
  await trigger.click(); const dialog = page.getByRole("dialog", { name: "Legg til medisin", exact: true });
  await expect(dialog).toHaveCSS("animation-name", /drawer-enter/);
  await expectBottomDrawer(page, dialog);
  await dialog.getByLabel("Navn", { exact: true }).fill("Syntetisk medisinutkast");
  await dialog.getByLabel("Dose", { exact: true }).fill("Syntetisk dose");
  await dialog.evaluate(node => { node.scrollTop = 0; });
  await page.screenshot({ path: testInfo.outputPath("mobile-drawer-light.png") });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await dialog.evaluate(node => node.setAttribute("data-synthetic-resize-probe", "same-dialog"));
  await page.setViewportSize({ width: 390, height: 500 });
  await expectBottomDrawer(page, dialog);
  await dialog.getByRole("button", { name: "Lagre opplysning", exact: true }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("button", { name: "Lagre opplysning", exact: true })).toBeInViewport();
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme }); await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
    await expectBottomDrawer(page, dialog);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(dialog.locator('[data-slot="dialog-drawer-handle"]')).toBeHidden();
  await expect(dialog).toHaveAttribute("data-synthetic-resize-probe", "same-dialog");
  await expect(dialog.getByLabel("Navn", { exact: true })).toHaveValue("Syntetisk medisinutkast");
  await expect(dialog.getByLabel("Dose", { exact: true })).toHaveValue("Syntetisk dose");
  const desktop = await dialog.boundingBox(); expect(desktop).not.toBeNull();
  expect(Math.abs(desktop!.x + desktop!.width / 2 - 640)).toBeLessThanOrEqual(1);
  expect(Math.abs(desktop!.y + desktop!.height / 2 - 450)).toBeLessThanOrEqual(1);
  await dialog.evaluate(node => { node.scrollTop = 0; });
  await page.screenshot({ path: testInfo.outputPath("desktop-dialog-light.png") });
  await page.setViewportSize({ width: 390, height: 844 }); await expectBottomDrawer(page, dialog);
  for (let index = 0; index < 14; index++) { await page.keyboard.press("Tab"); await expectFocusInside(dialog); }
  page.once("dialog", confirmation => confirmation.dismiss()); await page.keyboard.press("Escape");
  await expect(dialog.getByLabel("Navn", { exact: true })).toHaveValue("Syntetisk medisinutkast");
  const cancelPrompts:string[]=[];page.on("dialog",async confirmation=>{cancelPrompts.push(confirmation.type());await confirmation.dismiss();});
  await dialog.getByRole("button", { name: "Avbryt", exact: true }).click();expect(cancelPrompts).toEqual([]);
  await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused(); expect(writes).toEqual([]);
});

test("nested new-place drawer traps focus and returns to the parent drawer and trigger", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: "reduce" });
  const writes = await syntheticApi(page); await page.goto("/history/2026-10-22");
  const trigger = page.locator("#night").getByRole("button", { name: /endre sted for natten$/ });
  await trigger.click(); const parent = page.getByRole("dialog", { name: "Hvor sov du?", exact: true });
  await expectBottomDrawer(page, parent);
  const select = parent.getByRole("combobox", { name: "Velg sted", exact: true });
  await select.click(); await page.getByRole("option", { name: "Legg til sted", exact: true }).click();
  const child = page.getByRole("dialog", { name: "Nytt sted", exact: true });
  await expectBottomDrawer(page, child);
  await child.getByLabel("Navn", { exact: true }).fill("Syntetisk nytt sted");
  for (let index = 0; index < 8; index++) { await page.keyboard.press("Tab"); await expectFocusInside(child); }
  await page.keyboard.press("Escape"); await expect(child).toHaveCount(0);
  await expectBottomDrawer(page, parent); await expect(select).toBeFocused();
  await page.keyboard.press("Escape"); await expect(parent).toHaveCount(0); await expect(trigger).toBeFocused(); expect(writes).toEqual([]);
});

test("reduced motion uses a fade and factor dialogs remain usable in short mobile viewports", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 500 }); await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await syntheticApi(page); await page.goto("/history/2026-10-22");
  await page.locator("#day").getByRole("button", { name: "Faktor", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Mulige påvirkningsfaktorer", exact: true });
  await expectBottomDrawer(page, dialog); await expect(dialog).toHaveCSS("transform", "none");
  await expect(dialog).toHaveCSS("animation-name", /fade/i);
  await dialog.getByLabel("Søk etter faktor", { exact: true }).fill("Syntetisk egendefinert faktor");
  await page.setViewportSize({ width: 640, height: 700 });
  await expect(dialog.locator('[data-slot="dialog-drawer-handle"]')).toBeHidden();
  await expect(dialog.getByLabel("Søk etter faktor", { exact: true })).toHaveValue("Syntetisk egendefinert faktor");
  await page.setViewportSize({ width: 360, height: 500 }); await expectBottomDrawer(page, dialog);
  await dialog.getByRole("button", { name: "Legg til «Syntetisk egendefinert faktor»", exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Lagre faktorer", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#day").getByRole("button", { name: "Syntetisk egendefinert faktor", exact: true })).toBeVisible();
});
