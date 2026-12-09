import { test, expect } from "@playwright/test";

test("journal controls have distinct names and mobile targets are usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(5);
    const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk", timeZone: "Europe/Oslo", isDemo: false, aiConsent: true, autoLog: false };
    const data = path === 'session' ? {user:{id:profile.userId},profile,capabilities:{openai:true}} : path === 'places' ? {places:[],stays:[]} : path === 'day' ? {date:url.searchParams.get('date'),kind:url.searchParams.get('kind'),entry:null,metrics:[],sleep:null,activities:[],weather:null,moon:null,events:[],registrationContext:{placeId:null,placeVersionId:null,timeZone:'Europe/Oslo',timeZoneSource:'profile',source:'unknown'}} : {};
    await route.fulfill({ json: { data }, headers: { 'Cache-Control': 'no-store' } });
  });
  await page.goto('/history/2026-10-20');
  const day = page.locator('#day');
  const sleep = page.locator('#night').getByRole('radiogroup', { name: 'Hvordan opplevde du søvnen?' });
  await expect(sleep.getByRole('radio')).toHaveText(['Svært dårlig', 'Dårlig', 'Middels', 'God', 'Svært god']);
  const energy = day.getByRole('radiogroup', { name: 'Hvordan var energien?' });
  await expect(energy.getByRole('radio')).toHaveText(['Svært lav', 'Lav', 'Middels', 'Høy', 'Svært høy']);
  await energy.getByRole('radio', { name: 'Svært lav' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(energy.getByRole('radio', { name: 'Lav', exact: true })).toBeFocused();
  await expect(energy.getByRole('radio', { checked: true })).toHaveCount(0);
  for (const target of [page.getByRole('link', {name:'Natt',exact:true}), page.getByRole('link', {name:'Dag',exact:true}), day.getByRole('radio', {name:'Svært lav'}), page.getByRole('link', {name:'Innstillinger',exact:true})]) {
    const box = await target.boundingBox();
    expect(box && [box.width, box.height]).toEqual([expect.any(Number), expect.any(Number)]);
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});
