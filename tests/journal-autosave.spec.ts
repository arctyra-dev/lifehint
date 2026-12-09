import { expect, test, type Page } from "@playwright/test";

// Entirely synthetic journal owners, places and entries; no provider/database access.
const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk autosave", timeZone: "Europe/Oslo", isDemo: false, aiConsent: false, autoLog: false };
const placeId = "22222222-2222-4222-8222-222222222222", versionId = "33333333-3333-4333-8333-333333333333";
async function setup(page: Page, mode: "normal" | "held" | "lost" | "conflict" = "normal", connectionStatus?: string) {
  const writes: Record<string, unknown>[] = [], saved: Record<string, Record<string, unknown>> = {}, receipts = new Map<string, Record<string, unknown>>();
  let release = () => {}; const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.slice(5), kind = url.searchParams.get("kind") ?? "day";
    let data: unknown = {};
    if (endpoint === "session") data = { user: { id: profile.userId }, profile, capabilities: {} };
    if (endpoint === "places") data = { places: [{ id: placeId, name: "Syntetisk hjem", favorite: true, archived: false, timeZone: "Europe/Oslo", currentVersionId: versionId }], stays: [] };
    if (endpoint === "day-context") data = { metrics: [], sleep: { id: "synthetic-sleep" }, connections: connectionStatus ? [{ provider: "garmin", status: connectionStatus }] : [], insight: null };
    if (endpoint === "day" && request.method() === "GET") data = { date: url.searchParams.get("date"), kind, entry: saved[kind] ?? null, metrics: [], activities: [], sleep: null, events: [], weather: null, registrationContext: { placeId, placeVersionId: versionId, timeZone: "Europe/Oslo", timeZoneSource: "place", source: "default" } };
    if (endpoint === "day" && request.method() === "PUT") {
      const input = request.postDataJSON(); writes.push(input);
      const previous = saved[input.kind];
      const result = receipts.get(input.requestId) ?? { ...input, id: "44444444-4444-4444-8444-444444444444", revision: Number(previous?.revision ?? 0) + 1, timeZone: "Europe/Oslo", source: { provider: "manual" }, updatedAt: "2026-10-24T10:00:00Z", createdAt: "2026-10-24T10:00:00Z" };
      if (mode === "conflict" && writes.length === 1) {
        saved[input.kind] = { ...result, revision: 7, note: "Syntetisk endring fra annen økt" };
        await route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Syntetisk revisjonskonflikt" } } }); return;
      }
      saved[input.kind] = result; receipts.set(input.requestId, result); data = result;
      if (mode === "held" && writes.length === 1) await held;
      if (mode === "lost" && writes.length === 1) { await route.abort("failed"); return; }
    }
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto(connectionStatus ? "/today" : "/history/2026-10-22"); await expect(page.locator("#night").getByLabel("Kort notat")).toBeVisible();
  return { writes, release };
}

test("discrete values save immediately while an unblurred note and the other period stay untouched", async ({ page }) => {
  const { writes, release } = await setup(page, "held"); const night = page.locator("#night"), day = page.locator("#day");
  await expect(night.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(day.getByRole("radio", { checked: true })).toHaveCount(0);
  expect(writes).toEqual([]); await expect(page.getByRole("button", { name: /^Lagre (dag|natt)$/ })).toHaveCount(0);
  await night.getByRole("radio", { name: "Middels", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(night.getByRole("status")).toHaveText("Lagrer …");
  await night.getByLabel("Kort notat").fill("Syntetisk tekst mens lagring pågår");
  expect(writes[0]).toMatchObject({ quality: 3, note: "", placeId, placeVersionId: versionId, expectedRevision: 0 });
  release(); await expect(night.getByRole("status")).toContainText("ikke lagret");
  await expect(night.getByLabel("Kort notat")).toHaveValue("Syntetisk tekst mens lagring pågår");
  expect(writes).toHaveLength(1);
  await day.focus(); await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toMatchObject({ quality: 3, note: "Syntetisk tekst mens lagring pågår", expectedRevision: 1 });
  await expect(night.getByRole("status")).toContainText("Lagret");
  await expect(night.getByRole("status")).toBeVisible();
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await expect(day.getByLabel("Kort notat")).toHaveValue("");
  await page.reload(); await expect(night.getByLabel("Kort notat")).toHaveValue("Syntetisk tekst mens lagring pågår");
  const rating = night.getByRole("radio", { name: "Middels", exact: true });
  await expect(rating).toBeChecked();
  await rating.click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[2]).toMatchObject({ quality: null, energy: null, expectedRevision: 2 });
  await expect(night.getByRole("status")).toHaveText("Lagret");
  await page.reload();
  await expect(night.getByRole("radio")).toHaveCount(5);
  await expect(night.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(day.getByRole("radio", { checked: true })).toHaveCount(0);
});

test("retry reuses the unresolved request and then sends the newer edit", async ({ page }) => {
  const { writes } = await setup(page, "lost"); const day = page.locator("#day");
  await day.getByRole("radio", { name: "Lav", exact: true }).click();
  await expect(day.getByRole("button", { name: "Prøv lagring igjen", exact: true })).toBeVisible();
  await expect(day.getByRole("status")).toContainText("ikke lagret");
  await day.getByRole("radio", { name: "Svært høy", exact: true }).click();
  expect(writes).toHaveLength(1);
  await day.getByRole("button", { name: "Prøv lagring igjen", exact: true }).click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[1]).toEqual(writes[0]); expect(writes[2]).toMatchObject({ expectedRevision: 1, energy: 5 });
  await expect(day.getByRole("status")).toContainText("Lagret");
});

test("a revision conflict keeps the local note and pauses autosave until explicit review", async ({ page }) => {
  const { writes } = await setup(page, "conflict"); const night = page.locator("#night");
  await night.getByLabel("Kort notat").fill("Syntetisk lokalt notat"); await dayFocus();
  await expect(night.getByRole("button", { name: "Sammenlign med lagret versjon", exact: true })).toBeVisible();
  await expect(night.getByRole("status")).toContainText("ikke lagret");
  await expect(night.getByLabel("Kort notat")).toHaveValue("Syntetisk lokalt notat");
  await night.getByRole("radio", { name: "God", exact: true }).click(); expect(writes).toHaveLength(1);
  await night.getByRole("button", { name: "Sammenlign med lagret versjon", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Syntetisk endring fra annen økt");
  await page.getByRole("dialog").getByRole("button", { name: "Last inn lagret versjon", exact: true }).click();
  await expect(night.getByLabel("Kort notat")).toHaveValue("Syntetisk endring fra annen økt");
  await night.getByRole("radio", { name: "Svært god", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2); expect(writes[1]).toMatchObject({ expectedRevision: 7, quality: 5, note: "Syntetisk endring fra annen økt" });
  async function dayFocus() { await page.locator("#day").focus(); }
});

for (const status of ["error", "expired", "connected"]) test(`partial Garmin data reports connection status ${status}`, async ({ page }) => {
  await setup(page, "normal", status);
  const notice = page.getByText("Garmin-tilkoblingen trenger oppfølging.");
  if (status === "connected") await expect(notice).toHaveCount(0);
  else { await expect(notice).toBeVisible(); await expect(page.getByRole("link", { name: "Garmin-innstillinger", exact: true })).toHaveAttribute("href", "/settings#tilkoblinger"); }
});
