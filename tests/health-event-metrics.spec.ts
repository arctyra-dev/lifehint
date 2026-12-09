import { test, expect } from "@playwright/test";

test("event cards show editable facts without importing read-only metrics or notices", async ({ page }) => {
  const metricsRequests: string[] = [];
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname.slice(5);
    const profile = { userId: "11111111-1111-4111-8111-111111111111", timeZone: "Europe/Oslo", displayName: "Syntetisk bruker", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
    let data: unknown = {};
    if (path === "session") data = { user: { id: profile.userId }, profile, capabilities: {} };
    if (path === "profile") data = { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] };
    if (path === "events") data = { events: [{ id: "33333333-3333-4333-8333-333333333333", type: "illness", title: "Syntetisk hendelse", startDate: "2026-01-01", endDate: null, notes: "## wearables\nMin redigerbare notattekst", symptoms: [{ code: "synthetic", label: "Syntetisk symptom", severity: 3, notes: "Skjult opprinnelig symptomtekst" }], factors: [{ code: "synthetic", label: "Redigerbar faktor", value: true }], actions: [{ id: "44444444-4444-4444-8444-444444444444", title: "Redigerbart tiltak", details: "Oppgitt tiltaksdetalj" }], importConflict: true, source: { provider: "demo" }, revision: 1 }], symptomDefinitions: [] };
    if (path.endsWith("/metrics")) metricsRequests.push(path);
    await route.fulfill({ json: { data } });
  });
  await page.goto("/health?section=events");
  const card = page.getByRole("article", { name: "Syntetisk hendelse", exact: true });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Syntetisk symptom · 3/5");
  await expect(card).toContainText("Redigerbar faktor");
  await expect(card).toContainText("Redigerbart tiltak");
  await expect(card).not.toContainText("Skjult opprinnelig symptomtekst");
  await expect(card).not.toContainText("Nye kildeopplysninger");
  await expect(card.getByText("Målinger i perioden", { exact: true })).toHaveCount(0);
  await card.getByText("Eldre notat om målinger", { exact: true }).click();
  await expect(card).toContainText("Min redigerbare notattekst");
  await card.getByRole("button", { name: "Rediger hendelse", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Rediger hendelse", exact: true });
  await expect(editor.getByLabel("Beskrivelse", { exact: true })).toHaveValue("## wearables\nMin redigerbare notattekst");
  await expect(editor.getByLabel("Detaljer for tiltak 1", { exact: true })).toHaveValue("Oppgitt tiltaksdetalj");
  expect(metricsRequests).toEqual([]);
});
