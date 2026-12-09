import { expect, test, type Page } from "@playwright/test";
import type { DailyEntry, EntryInput, EntryKind, Place, SessionView } from "../src/contracts";

// Independent synthetic registration context. Existing stays are never changed.
test.use({ timezoneId: "Europe/Oslo", serviceWorkers: "block" });
const owner = "11111111-1111-4111-8111-111111111111", placeId = "22222222-2222-4222-8222-222222222222", historicalVersion = "33333333-3333-4333-8333-333333333333";
const profile = { userId: owner, displayName: "Syntetisk stedstest", timeZone: "Europe/Oslo", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
const session: SessionView = { user: { id: owner, email: "synthetic@example.test" }, profile, capabilities: { openai: false, garmin: false, frost: false }, budget: null };
async function setup(page: Page, historical = false) {
  const posted: EntryInput[] = [], otherWrites: string[] = [];
  const places: Place[] = [{ id: placeId, name: "Syntetisk New York", latitude: null, longitude: null, timeZone: historical ? "Europe/Oslo" : "America/New_York", favorite: true, archived: historical, version: historical ? 2 : 1 }];
  const entries = new Map<string, DailyEntry>();
  if (historical) entries.set("night", { id: "44444444-4444-4444-8444-444444444444", date: "2026-10-20", kind: "night", quality: 3, note: "Syntetisk historisk natt", factors: [], symptoms: [], placeId, placeVersionId: historicalVersion, timeZone: "America/New_York", timeZoneSource: "place", rememberedLater: false, revision: 1, source: { provider: "demo" }, createdAt: "2026-10-20T12:00:00Z", updatedAt: "2026-10-20T12:00:00Z" });
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.slice(5);
    let data: unknown = {};
    if (endpoint === "session") data = session;
    else if (endpoint === "places") data = { places, stays: [] };
    else if (endpoint === "day" && request.method() === "PUT") {
      const input: EntryInput = request.postDataJSON(); posted.push(input);
      const saved: DailyEntry = { ...input, id: entries.get(input.kind)?.id ?? "55555555-5555-4555-8555-555555555555", revision: (entries.get(input.kind)?.revision ?? 0) + 1, source: { provider: "demo" }, createdAt: "2026-10-20T12:00:00Z", updatedAt: "2026-10-20T12:00:00Z", timeZone: input.placeVersionId === historicalVersion ? "America/New_York" : input.placeId ? places[0].timeZone : profile.timeZone };
      entries.set(input.kind, saved); data = saved;
    } else if (endpoint === "day") {
      const kind = url.searchParams.get("kind") as EntryKind, entry = entries.get(kind) ?? null;
      data = { date: "2026-10-20", kind, entry, metrics: [], sleep: null, activities: [], weather: null, events: [], registrationContext: { placeId: entry?.placeId ?? null, placeVersionId: entry?.placeVersionId ?? null, timeZone: entry?.timeZone ?? profile.timeZone, timeZoneSource: entry?.timeZoneSource ?? "profile", source: entry ? "entry" : "unknown" }, stays: [] };
    } else if (request.method() !== "GET") otherWrites.push(endpoint);
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto("/history/2026-10-20");
  await expect(page.locator("#night").getByRole("button", { name: /endre sted for natten$/ })).toBeVisible();
  return { posted, otherWrites };
}
async function selectPlace(page: Page, kind: "night" | "day", option: string) {
  await page.locator(`#${kind}`).getByRole("button", { name: new RegExp(`endre sted for ${kind === "night" ? "natten" : "dagen"}$`) }).click();
  const dialog = page.getByRole("dialog", { name: kind === "night" ? "Hvor sov du?" : "Hvor var du?", exact: true });
  await dialog.getByRole("combobox", { name: "Velg sted", exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test("opening and canceling either place dialog never creates an entry or a dated stay", async ({ page }) => {
  const { posted, otherWrites } = await setup(page);
  for (const kind of ["night", "day"] as const) {
    await page.locator(`#${kind}`).getByRole("button", { name: /endre sted for/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Registrer opphold", exact: true })).toHaveCount(0);
    await expect(dialog.getByText(/^Tidssone:/)).toHaveCount(0);
    await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0);
  }
  expect(posted).toEqual([]); expect(otherWrites).toEqual([]);
});

test("night place selection belongs only to that night-to date and creates no stay", async ({ page }) => {
  const { posted, otherWrites } = await setup(page);
  await selectPlace(page, "night", "Syntetisk New York");
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ date: "2026-10-20", kind: "night", placeId });
  await expect(page.locator("#day").getByRole("button", { name: "Velg sted · endre sted for dagen", exact: true })).toBeVisible();
  expect(otherWrites).toEqual([]);
});

test("an explicitly unknown place clears only its saved period without changing the date", async ({ page }) => {
  const { posted, otherWrites } = await setup(page, true);
  await selectPlace(page, "night", "Sted ikke oppgitt");
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ date: "2026-10-20", kind: "night", placeId: null, expectedRevision: 1 });
  expect(otherWrites).toEqual([]);
});

test("an archived historical place retains its frozen geographic version when the night rating changes", async ({ page }) => {
  const { posted, otherWrites } = await setup(page, true);
  const night = page.locator("#night");
  await night.getByRole("button", { name: /Syntetisk New York · endre sted for natten$/ }).click();
  const dialog = page.getByRole("dialog", { name: "Hvor sov du?", exact: true });
  await dialog.getByRole("combobox", { name: "Velg sted", exact: true }).click();
  await expect(page.getByRole("option", { name: "Syntetisk New York", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0);
  expect(posted).toEqual([]);
  await night.getByRole("radio", { name: "God", exact: true }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ date: "2026-10-20", kind: "night", quality: 4, placeId, placeVersionId: historicalVersion, expectedRevision: 1 });
  expect(otherWrites).toEqual([]);
});
