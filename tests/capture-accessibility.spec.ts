import { test, expect } from "@playwright/test";

test("clarification controls have distinct names and mobile targets are usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(5);
    const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk", timeZone: "Europe/Oslo", isDemo: false, aiConsent: true, autoLog: false };
    const items = ([['energy','Energi A',null],['energy','Energi A',null],['energy','',null],['energy','',null],['factor','Faktor A',{value:null}],['symptom','Symptom A',{severity:null}],['place','Sted A',null]] as const).map(([type,label,value], index) => ({ id: `synthetic-${index}`, type, label, value, date: '2026-10-20', kind: null, status: 'draft', clarification: null }));
    const data = path === 'session' ? {user:{id:profile.userId},profile,capabilities:{openai:true}} : path === 'places' ? {places:[],stays:[]} : path === 'day' ? {date:url.searchParams.get('date'),kind:url.searchParams.get('kind'),entry:null,metrics:[],sleep:null,activities:[],weather:null,moon:null,events:[],registrationContext:{placeId:null,placeVersionId:null,timeZone:'Europe/Oslo',timeZoneSource:'profile',source:'unknown'}} : path === 'captures' ? {id:'synthetic-capture',status:'needs_clarification',items} : {};
    await route.fulfill({ json: { data }, headers: { 'Cache-Control': 'no-store' } });
  });
  await page.goto('/history/2026-10-20');
  const day = page.locator('#day');
  await day.getByLabel('Beskriv dagen').fill('Syntetisk test');
  await day.getByRole('button', { name: 'Fyll ut med KI' }).click();
  for (const name of ['Dag eller natt til for Energi A, forslag 1','Dag eller natt til for Energi A, forslag 2','Energi for Energi A, forslag 1','Energi for Energi A, forslag 2','Energi for forslag 3','Energi for forslag 4','Verdi for Faktor A, forslag 5','Symptomstyrke for Symptom A, forslag 6','Bekreft sted for Sted A, forslag 7']) {
    await expect(day.getByRole('combobox', { name, exact: true })).toBeVisible();
  }
  const select = day.getByRole('combobox', { name: 'Energi for Energi A, forslag 1', exact: true });
  await select.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(select).toBeFocused();
  for (const target of [page.getByRole('link', {name:'Natt',exact:true}), page.getByRole('link', {name:'Dag',exact:true}), day.getByRole('radio', {name:'1 av 5'}), page.getByRole('link', {name:'Innstillinger',exact:true})]) {
    const box = await target.boundingBox();
    expect(box && [box.width, box.height]).toEqual([expect.any(Number), expect.any(Number)]);
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});
