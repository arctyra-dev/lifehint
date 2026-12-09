import { expect, test, type Page } from "@playwright/test";
import type { DailyEntry, EntryInput, EntryKind } from "../src/contracts";

// Synthetic journal fixtures. No real APIs or database.
test.use({ serviceWorkers: "block", timezoneId: "Europe/Oslo" });
const date = "2026-10-22";
const stamp = "2026-10-24T10:00:00Z";
function gate() { let release = () => {}; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; }

async function setup(page: Page, options: { note: string; holdWrite?: boolean; holdRefresh?: boolean }) {
  const writeGate = gate(), refreshGate = gate();
  const writes: EntryInput[] = [];
  const saved: Partial<Record<EntryKind, DailyEntry>> = {
    night: { id: "55555555-5555-4555-8555-555555555555", date, kind: "night", revision: 1, note: options.note, energy: null, quality: null, factors: [], symptoms: [], placeId: null, placeVersionId: null, timeZone: "Europe/Oslo", rememberedLater: true, source: { provider: "manual" }, createdAt: stamp, updatedAt: stamp },
  };
  let nightReads = 0;
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(5), method = request.method();
    let data: unknown;
    if (path === "session") data = { user: { id: "11111111-1111-4111-8111-111111111111" }, profile: { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk samtidighetstest", timeZone: "Europe/Oslo", isDemo: false }, capabilities: {} };
    else if (path === "places") data = { places: [], stays: [] };
    else if (path === "day" && method === "GET") {
      const kind = url.searchParams.get("kind") as EntryKind;
      if (kind === "night") {
        nightReads += 1;
        if (options.holdRefresh && nightReads === 2) await refreshGate.promise;
      }
      data = { date, kind, entry: saved[kind] ?? null, metrics: [], sleep: null, activities: [], events: [], weather: null, registrationContext: { placeId: null, placeVersionId: null, timeZone: "Europe/Oslo", timeZoneSource: "profile", source: "unknown" } };
    } else if (path === "day" && method === "PUT") {
      const input = request.postDataJSON() as EntryInput; writes.push(input);
      const previous = saved[input.kind];
      if (input.expectedRevision !== (previous?.revision ?? 0)) return route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Syntetisk revisjonskonflikt" } } });
      const result: DailyEntry = { ...input, id: previous?.id ?? "55555555-5555-4555-8555-555555555555", revision: (previous?.revision ?? 0) + 1, timeZone: "Europe/Oslo", source: { provider: "manual" }, createdAt: stamp, updatedAt: stamp };
      saved[input.kind] = result;
      if (options.holdWrite && writes.length === 1) await writeGate.promise;
      data = result;
    } else return route.fulfill({ status: 503, json: { error: { code: "SYNTHETIC_UNAVAILABLE", message: "Uventet endepunkt i syntetisk test." } } });
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto(`/history/${date}`);
  await expect(page.locator("#night").getByLabel("Kort notat", { exact: true })).toBeVisible();
  return {
    writes,
    nightReads: () => nightReads,
    releaseWrite: writeGate.release,
    completeRefresh: () => {
      saved.night = { ...saved.night!, revision: 2, note: "Syntetisk ekstern endring" };
      refreshGate.release();
    },
  };
}

test("a delayed agent refresh protects a newer local factor draft", async ({ page }) => {
  const state = await setup(page, { note: "Syntetisk original", holdRefresh: true });
  const night = page.locator("#night");
  await page.evaluate(date => {
    window.dispatchEvent(new CustomEvent("lifehint:agent-journal-changed", { detail: { date, kind: "night" } }));
  }, date);
  await expect.poll(state.nightReads).toBe(2);

  await night.getByRole("button", { name: "Faktor", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Søk etter faktor").fill("Syntetisk ekstra faktor");
  await dialog.getByRole("button", { name: "Legg til «Syntetisk ekstra faktor»" }).click();
  await expect(dialog.getByText("Syntetisk ekstra faktor", { exact: true })).toBeVisible();
  state.completeRefresh();
  await expect(night.getByText("En nyere versjon er lagret", { exact: true })).toHaveCount(1);
  await expect(dialog.getByText("Syntetisk ekstra faktor", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Avbryt" }).click();
  await expect(night.getByLabel("Kort notat", { exact: true })).toHaveValue("Syntetisk original");
  expect(state.writes).toHaveLength(0);
});

test("a blurred note reverted to its original value supersedes an in-flight note write", async ({ page }) => {
  const state = await setup(page, { note: "Syntetisk original A", holdWrite: true });
  const night = page.locator("#night"), day = page.locator("#day"), note = night.getByLabel("Kort notat", { exact: true });
  await note.fill("Syntetisk mellomverdi B"); await day.focus();
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0]).toMatchObject({ note: "Syntetisk mellomverdi B", expectedRevision: 1 });
  await note.fill("Syntetisk original A"); await day.focus();
  state.releaseWrite();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1]).toMatchObject({ note: "Syntetisk original A", expectedRevision: 2 });
  await expect(night.getByRole("status")).toContainText("Lagret");
  await expect(note).toHaveValue("Syntetisk original A");
  await page.reload(); await expect(note).toHaveValue("Syntetisk original A");
});
