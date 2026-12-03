import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

const arrangementLabels = { unknown: "Ikke oppgitt", alone: "Alene", shared_room: "Sammen – delt rom, egen seng", shared_bed: "Sammen – delt seng" } as const;
const arrangementShort = { unknown: "Ikke oppgitt", alone: "Alene", shared_room: "Delt rom", shared_bed: "Delt seng" } as const;
const arrangementBadge = (page: Page) => page.locator("#night").getByRole("button", { name: /endre soveforhold for natten/ });
async function chooseArrangement(page: Page, value: keyof typeof arrangementLabels) {
  await arrangementBadge(page).click();
  const dialog = page.getByRole("dialog", { name: "Hvordan sov du?", exact: true });
  await dialog.getByRole("combobox", { name: "Soveforhold", exact: true }).click();
  await page.getByRole("option", { name: arrangementLabels[value], exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(arrangementBadge(page)).toHaveText(arrangementShort[value]);
}

// Entirely synthetic journal state. Provider calls and account data never enter these tests.
async function setup(page: Page, mode: "normal" | "lost" | "conflict" = "normal") {
  const writes: Record<string, unknown>[] = [], saved: Record<string, Record<string, unknown>> = {}, receipts = new Map<string, Record<string, unknown>>();
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.slice(5), kind = url.searchParams.get("kind") ?? "day";
    let data: unknown = {};
    if (endpoint === "session") data = { user: { id: "11111111-1111-4111-8111-111111111111" }, profile: { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk natt", timeZone: "Europe/Oslo", isDemo: false, aiConsent: false, autoLog: false }, capabilities: {} };
    if (endpoint === "places") data = { places: [{ id: "22222222-2222-4222-8222-222222222222", name: "Syntetisk sted med et ekstra langt navn for mobilvisning", timeZone: "Europe/Oslo", favorite: true, archived: false }], stays: [] };
    if (endpoint === "day" && request.method() === "GET") data = { date: url.searchParams.get("date"), kind, entry: saved[kind] ?? null, registrationContext: { placeId: "22222222-2222-4222-8222-222222222222", placeVersionId: null, timeZone: "Europe/Oslo", source: "default" }, metrics: [], activities: [], sleep: null, events: [], weather: null };
    if (endpoint === "day" && request.method() === "PUT") {
      const input = request.postDataJSON(); writes.push(input);
      const previous = saved[input.kind];
      const result = receipts.get(input.requestId) ?? { ...input, id: "44444444-4444-4444-8444-444444444444", revision: Number(previous?.revision ?? 0) + 1, timeZone: "Europe/Oslo", source: { provider: "manual" }, updatedAt: "2026-10-20T10:00:00Z", createdAt: "2026-10-20T10:00:00Z" };
      if (mode === "conflict" && writes.length === 1) {
        saved[input.kind] = { ...result, revision: 7, sleepingArrangement: "shared_bed" };
        await route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Syntetisk revisjonskonflikt" } } }); return;
      }
      saved[input.kind] = result; receipts.set(input.requestId, result); data = result;
      if (mode === "lost" && writes.length === 1) { await route.abort("failed"); return; }
    }
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto("/history/2026-10-20");
  await expect(arrangementBadge(page)).toBeVisible();
  return writes;
}

test("night choices save on the historical night-to date, retain other edits and clear to unanswered", async ({ page }) => {
  const writes = await setup(page), night = page.locator("#night"), day = page.locator("#day"), arrangement = arrangementBadge(page);
  await expect(arrangement).toHaveText("Ikke oppgitt"); expect(writes).toHaveLength(0);
  await expect(day.getByRole("button", { name: /endre soveforhold/ })).toHaveCount(0);
  for (const value of ["alone", "shared_room", "shared_bed"] as const) {
    const count = writes.length; await chooseArrangement(page, value);
    await expect.poll(() => writes.length).toBe(count + 1);
    await expect(night.getByRole("status")).toContainText("Lagret");
    expect(writes.at(-1)).toMatchObject({ date: "2026-10-20", kind: "night", sleepingArrangement: value, rememberedLater: true });
    await page.reload(); await expect(arrangement).toHaveText(arrangementShort[value]);
  }
  await night.getByRole("radio", { name: "3 av 5", exact: true }).click();
  await expect.poll(() => writes.at(-1)).toMatchObject({ quality: 3, sleepingArrangement: "shared_bed" });
  await expect(night.getByRole("status")).toContainText("Lagret");
  await chooseArrangement(page, "unknown"); await expect.poll(() => writes.at(-1)).toMatchObject({ quality: 3, sleepingArrangement: null });
  await expect(night.getByRole("status")).toContainText("Lagret"); await page.reload(); await expect(arrangement).toHaveText("Ikke oppgitt");
  mkdirSync(".local/night-context-default", { recursive: true });
  for (const width of [390, 1440]) for (const theme of ["light", "dark"] as const) {
    await page.setViewportSize({ width, height: 1000 }); await page.emulateMedia({ colorScheme: theme });
    await expect(arrangement).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const place = night.getByRole("button", { name: /endre sted for natten/ });
    await expect(place).toHaveAttribute("title", "Syntetisk sted med et ekstra langt navn for mobilvisning");
    const sleepBox = await arrangement.boundingBox(), placeBox = await place.boundingBox();
    expect(sleepBox).not.toBeNull(); expect(placeBox).not.toBeNull();
    expect(sleepBox!.x + sleepBox!.width).toBeLessThan(placeBox!.x);
    expect(Math.abs(sleepBox!.y - placeBox!.y)).toBeLessThan(2);
    await night.screenshot({ path: `.local/night-context-default/night-${width}-${theme}.png` });
  }
});

test("lost-response retry keeps the exact context request before sending a newer arrangement", async ({ page }) => {
  const writes = await setup(page, "lost"), night = page.locator("#night"), arrangement = arrangementBadge(page);
  await chooseArrangement(page, "alone"); await expect(night.getByRole("button", { name: "Prøv lagring igjen", exact: true })).toBeVisible();
  await chooseArrangement(page, "shared_room"); expect(writes).toHaveLength(1);
  await night.getByRole("button", { name: "Prøv lagring igjen", exact: true }).click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[1]).toEqual(writes[0]); expect(writes[2]).toMatchObject({ expectedRevision: 1, sleepingArrangement: "shared_room" });
  await expect(night.getByRole("status")).toContainText("Lagret"); await page.reload(); await expect(arrangement).toHaveText("Delt rom");
});

test("conflict comparison retains local context until the saved version is explicitly adopted", async ({ page }) => {
  const writes = await setup(page, "conflict"), night = page.locator("#night"), arrangement = arrangementBadge(page);
  await chooseArrangement(page, "alone"); await expect(night.getByRole("button", { name: "Sammenlign med lagret versjon", exact: true })).toBeVisible();
  await expect(arrangement).toHaveText("Alene");
  await night.getByRole("button", { name: "Sammenlign med lagret versjon", exact: true }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog).toContainText("Soveforhold: Alene"); await expect(dialog).toContainText("Soveforhold: Sammen – delt seng");
  await dialog.getByRole("button", { name: "Behold utkastet", exact: true }).click(); await chooseArrangement(page, "shared_room"); expect(writes).toHaveLength(1);
  await night.getByRole("button", { name: "Sammenlign med lagret versjon", exact: true }).click(); await dialog.getByRole("button", { name: "Last inn lagret versjon", exact: true }).click();
  await expect(arrangement).toHaveText("Delt seng"); await night.getByRole("radio", { name: "4 av 5", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2); expect(writes[1]).toMatchObject({ expectedRevision: 7, quality: 4, sleepingArrangement: "shared_bed" });
});

test("keyboard opens and dismisses the independent context dialog without saving or losing focus", async ({ page }) => {
  const writes = await setup(page), badge = arrangementBadge(page);
  await badge.focus(); await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Hvordan sov du?", exact: true });
  await expect(dialog).toBeVisible();
  const select = dialog.getByRole("combobox", { name: "Soveforhold", exact: true });
  await expect(select).toBeFocused(); await page.keyboard.press("Enter");
  for (const label of Object.values(arrangementLabels)) await expect(page.getByRole("option", { name: label, exact: true })).toBeVisible();
  await page.keyboard.press("Escape"); await expect(select).toBeFocused();
  await page.keyboard.press("Escape"); await expect(dialog).not.toBeVisible(); await expect(badge).toBeFocused();
  expect(writes).toHaveLength(0);
});
