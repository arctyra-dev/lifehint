import { expect, test, type Page } from "@playwright/test";
import type { CaptureItem, CaptureView, DailyEntry, EntryInput, EntryKind } from "../src/contracts";

// Independent synthetic owner, entries, source text and provider replies. No real APIs or DB.
test.use({ serviceWorkers: "block", timezoneId: "Europe/Oslo" });
const date = "2026-10-22";
const captureId = "22222222-2222-4222-8222-222222222222";
const factorId = "33333333-3333-4333-8333-333333333333";
const symptomId = "44444444-4444-4444-8444-444444444444";
const stamp = "2026-10-24T10:00:00Z";
function gate() { let release = () => {}; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; }

async function setup(page: Page, options: { note?: string; holdWrite?: boolean; holdResolve?: boolean; holdReceiptRead?: boolean; externalOnCapture?: boolean; externalOnPoll?: boolean } = {}) {
  const writeGate = gate(), resolveGate = gate(), receiptGate = gate(), pollGate = gate();
  const writes: EntryInput[] = [], resolves: CaptureItem[][] = [], captureReads: CaptureView[] = [];
  const saved: Partial<Record<EntryKind, DailyEntry>> = {};
  const receipts = new Map<string, DailyEntry>();
  let capture: CaptureView | null = null;
  if (options.note !== undefined) saved.night = { id: "55555555-5555-4555-8555-555555555555", date, kind: "night", revision: 1, note: options.note, energy: null, quality: null, factors: [], symptoms: [], placeId: null, placeVersionId: null, timeZone: "Europe/Oslo", rememberedLater: true, source: { provider: "manual" }, createdAt: stamp, updatedAt: stamp };
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(5), method = request.method();
    let data: unknown;
    if (path === "session") data = { user: { id: "11111111-1111-4111-8111-111111111111" }, profile: { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk samtidighetstest", timeZone: "Europe/Oslo", isDemo: false, aiConsent: true, autoLog: false }, capabilities: { openai: true } };
    else if (path === "places") data = { places: [], stays: [] };
    else if (path === "day" && method === "GET") {
      const kind = url.searchParams.get("kind") as EntryKind;
      data = { date, kind, entry: saved[kind] ?? null, metrics: [], sleep: null, activities: [], events: [], weather: null, registrationContext: { placeId: null, placeVersionId: null, timeZone: "Europe/Oslo", timeZoneSource: "profile", source: "unknown" } };
    } else if (path === "day" && method === "PUT") {
      const input = request.postDataJSON() as EntryInput; writes.push(input);
      const previous = saved[input.kind];
      if (!receipts.has(input.requestId) && input.expectedRevision !== (previous?.revision ?? 0)) return route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Syntetisk revisjonskonflikt" } } });
      const result: DailyEntry = receipts.get(input.requestId) ?? { ...input, id: previous?.id ?? "55555555-5555-4555-8555-555555555555", revision: (previous?.revision ?? 0) + 1, timeZone: "Europe/Oslo", source: { provider: "manual" }, createdAt: stamp, updatedAt: stamp };
      saved[input.kind] = result; receipts.set(input.requestId, result);
      if (capture) for (const ref of input.captureRefs ?? []) if (ref.captureId === capture.id) capture = { ...capture, items: capture.items.map(item => ref.itemIds.includes(item.id) ? { ...item, status: "saved", recordId: result.id } : item) };
      if (options.holdWrite && writes.length === 1) await writeGate.promise;
      data = result;
    } else if (path === "captures" && method === "POST") {
      const input = request.postDataJSON();
      capture = { id: captureId, date: input.date, kind: input.kind, transcript: input.text, status: "needs_clarification", error: null, createdAt: stamp, updatedAt: stamp, items: [
        { id: factorId, type: "factor", date, kind: "night", label: "Syntetisk faktor", value: { code: "synthetic_factor", label: "Syntetisk faktor", value: true }, status: "draft", clarification: null },
        { id: symptomId, type: "symptom", date, kind: "night", label: "Syntetisk symptom", value: { code: "synthetic_symptom", label: "Syntetisk symptom", severity: 2 }, status: "draft", clarification: null },
      ] };
      if (options.externalOnCapture && saved.night) {
        saved.night = { ...saved.night, revision: 2, note: "Syntetisk ekstern endring" };
        capture = { ...capture, items: capture.items.map(item => item.id === factorId ? { ...item, status: "saved" as const } : item) };
      }
      if (options.externalOnPoll) capture = { ...capture, status: "queued", items: [] };
      data = capture;
    } else if (path === `captures/${captureId}/resolve` && method === "POST") {
      const input = request.postDataJSON() as { items: CaptureItem[] }; resolves.push(input.items);
      if (capture) capture = { ...capture, items: input.items };
      const response = structuredClone(capture);
      if (options.holdResolve && resolves.length === 1) await resolveGate.promise;
      data = response;
    } else if (path === `captures/${captureId}` && method === "GET") {
      if (options.externalOnPoll && capture && saved.night) {
        await pollGate.promise;
        saved.night = { ...saved.night, revision: 2, note: "Syntetisk ekstern endring" };
        capture = { ...capture, status: "saved" };
      }
      const response = structuredClone(capture)!; captureReads.push(response);
      if (options.holdReceiptRead && captureReads.length === 1) await receiptGate.promise;
      data = response;
    } else return route.fulfill({ status: 503, json: { error: { code: "SYNTHETIC_UNAVAILABLE", message: "Uventet endepunkt i syntetisk test." } } });
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto(`/history/${date}`);
  await expect(page.locator("#night").getByLabel("Kort notat", { exact: true })).toBeVisible();
  return { writes, resolves, captureReads, releaseWrite: writeGate.release, releaseResolve: resolveGate.release, releaseReceipt: receiptGate.release, releasePoll: pollGate.release };
}

async function requestSuggestions(page: Page) {
  const night = page.locator("#night");
  await night.getByLabel("Beskriv natten", { exact: true }).fill("Syntetisk beskrivelse med en faktor og et symptom.");
  await night.getByRole("button", { name: "Fyll ut med KI", exact: true }).click();
  return night.locator(".receipt-item").filter({ has: page.getByText("Syntetisk faktor", { exact: true }) });
}

for (const nestedDraft of ["factor", "text"] as const) test(`external refresh protects an isolated ${nestedDraft} draft`, async ({ page }) => {
  const state = await setup(page, { note: "Syntetisk original", externalOnPoll: true });
  const night = page.locator("#night"), description = night.getByLabel("Beskriv natten", { exact: true });
  await description.fill("Syntetisk innsendt tekst");
  await night.getByRole("button", { name: "Fyll ut med KI", exact: true }).click();
  await expect(night.getByRole("button", { name: "Fyll ut med KI", exact: true })).toBeEnabled();
  if (nestedDraft === "factor") {
    await night.getByRole("button", { name: "Faktor", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Søk etter faktor").fill("Syntetisk ekstra faktor");
    await dialog.getByRole("button", { name: "Legg til «Syntetisk ekstra faktor»" }).click();
    await expect(dialog.getByText("Syntetisk ekstra faktor", { exact: true })).toBeVisible();
  } else await description.fill("Syntetisk nytt tekstutkast");
  expect(state.writes).toHaveLength(0);
  state.releasePoll();
  await expect(night.getByText("En nyere versjon er lagret", { exact: true })).toHaveCount(1);
  if (nestedDraft === "factor") {
    await expect(page.getByRole("dialog").getByText("Syntetisk ekstra faktor", { exact: true })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Avbryt" }).click();
  } else await expect(description).toHaveValue("Syntetisk nytt tekstutkast");
  await expect(night.getByRole("button", { name: "Sammenlign med lagret versjon", exact: true })).toBeVisible();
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

test("an external revision does not replace the base while only a nested capture draft is pending", async ({ page }) => {
  const state = await setup(page, { note: "Syntetisk original", externalOnCapture: true });
  const night = page.locator("#night");
  await night.getByLabel("Beskriv natten", { exact: true }).fill("Syntetisk beskrivelse");
  await night.getByRole("button", { name: "Fyll ut med KI", exact: true }).click();
  await expect(night.getByRole("button", { name: "Sammenlign med lagret versjon", exact: true })).toBeVisible();
  await expect(night.getByLabel("Kort notat", { exact: true })).toHaveValue("Syntetisk original");
  await expect(night.locator(".receipt-item").filter({ has: page.getByText("Syntetisk symptom", { exact: true }) })).toBeVisible();
  expect(state.writes).toHaveLength(0);
});

test("a late suggestion response preserves an unrelated note edited while resolve is in flight", async ({ page }) => {
  const state = await setup(page, { holdResolve: true });
  const factor = await requestSuggestions(page), night = page.locator("#night"), note = night.getByLabel("Kort notat", { exact: true });
  const peer = night.locator(".receipt-item").filter({ has: page.getByText("Syntetisk symptom", { exact: true }) });
  await peer.getByText("Se eller endre forslaget", { exact: true }).click();
  const peerLabel = night.locator(`#label-${symptomId}`);
  await peerLabel.fill("Syntetisk gjennomgått symptom");
  await factor.getByRole("button", { name: "Bruk i registreringen", exact: true }).click();
  await expect.poll(() => state.resolves.length).toBe(1);
  await expect(peerLabel).toBeDisabled();
  await note.fill("Syntetisk nytt notat mens KI-forslaget avklares");
  state.releaseResolve();
  await expect.poll(() => state.writes.length).toBe(1);
  await expect(night.getByRole("button", { name: "Syntetisk faktor", exact: true })).toBeVisible();
  await expect(note).toHaveValue("Syntetisk nytt notat mens KI-forslaget avklares");
  await expect(peerLabel).toHaveValue("Syntetisk gjennomgått symptom");
  await expect(peerLabel).toBeEnabled();
  expect(state.writes[0]).toMatchObject({ note: "", factors: [{ code: "synthetic_factor", label: "Syntetisk faktor", value: true }], captureRefs: [{ captureId, itemIds: [factorId] }] });
  await page.locator("#day").focus();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1]).toMatchObject({ expectedRevision: 1, note: "Syntetisk nytt notat mens KI-forslaget avklares", factors: [{ code: "synthetic_factor", label: "Syntetisk faktor", value: true }] });
  await expect(page.locator("#day").getByLabel("Kort notat", { exact: true })).toHaveValue("");
});

test("a delayed capture receipt refresh preserves edits to another unaccepted draft", async ({ page }) => {
  const state = await setup(page, { holdReceiptRead: true });
  const factor = await requestSuggestions(page), night = page.locator("#night");
  await factor.getByRole("button", { name: "Bruk i registreringen", exact: true }).click();
  await expect.poll(() => state.captureReads.length).toBe(1);
  const symptom = night.locator(".receipt-item").filter({ has: page.getByText("Syntetisk symptom", { exact: true }) });
  await symptom.getByText("Se eller endre forslaget", { exact: true }).click();
  const label = night.locator(`#label-${symptomId}`);
  await label.fill("Syntetisk lokalt avklart symptom");
  const response = page.waitForResponse(reply => new URL(reply.url()).pathname === `/api/captures/${captureId}` && reply.request().method() === "GET");
  state.releaseReceipt(); await response;
  // Receipt response contains the original symptom; this is a genuine stale server reply.
  expect(state.captureReads[0].items.find(item => item.id === symptomId)?.label).toBe("Syntetisk symptom");
  await expect(night.locator(".receipt-item").filter({ has: page.getByText("Syntetisk faktor", { exact: true }) }).getByText("Lagret", { exact: true })).toBeVisible();
  await expect(label).toHaveValue("Syntetisk lokalt avklart symptom");
});
