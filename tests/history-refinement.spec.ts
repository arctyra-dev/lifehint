import { test,expect } from '@playwright/test';
test.use({baseURL:process.env.LIFEHINT_UI_URL??'http://localhost:3018',serviceWorkers:'block',launchOptions:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{}});
const date='2026-10-20';
const profile={userId:'11111111-1111-4111-8111-111111111111',displayName:'Synthetic diary',timeZone:'Europe/Oslo',isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};

test('formats normalized weight in kilograms and keeps wide axis labels inside the chart', async ({ page }) => {
  await page.setViewportSize({ width: 502, height: 1000 });
  const source = { provider: "demo" };
  const dates = ["2026-10-19", date, "2026-10-21"];
  await page.route("**/api/**", async route => {
    const endpoint = new URL(route.request().url()).pathname.slice(5);
    const days = dates.map((dayDate, index) => ({
      date: dayDate, kind: "day", entry: null, sleep: null, activities: [], weather: null, events: [],
      metrics: [
        { code: "steps", label: "Skritt", value: 14_200 + index * 925, unit: "steps", date: dayDate, source },
        ...(index === 1 ? [{ code: "weight", label: "Vekt", value: 73.4, unit: "kg", date: dayDate, source }] : []),
      ],
    }));
    const data = endpoint === "session" ? { user: { id: profile.userId }, profile, capabilities: {} }
      : endpoint === "history" ? { days } : {};
    await route.fulfill({ json: { data } });
  });
  await page.goto("/history?view=development&from=2026-10-19&to=2026-10-21&source=demo");
  await page.getByRole("radio", { name: "Aktivitet og energi" }).click();
  for (const title of ["Skritt", "Vekt"]) {
    const card = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    if (title === "Vekt") {
      await expect(card.getByText("73,4 kg", { exact: true })).toBeVisible();
      await expect(card.locator(".recharts-dot")).toHaveCount(1);
    } else {
      await expect(card.getByText("skritt", { exact: true })).toBeVisible();
      await expect(card.getByText(/16\s050 skritt/)).toBeVisible();
    }
    const ticks = card.locator(".recharts-cartesian-axis-tick-value").filter({ hasText: /^[\d\s,]+$/ });
    await expect(ticks.first()).toBeVisible();
    await expect.poll(async () => ticks.evaluateAll(labels => labels.every(label => {
      const left = label.getBoundingClientRect().left;
      const chart = label.closest('[data-slot="chart"]');
      return chart !== null && left >= chart.getBoundingClientRect().left - 1;
    }))).toBe(true);
  }
});
test('groups the date, opens day and night on a dedicated page, and selects chart metrics',async({page})=>{
 await page.route('**/api/**',async route=>{const url=new URL(route.request().url());const endpoint=url.pathname.slice(5);const days=['day','night'].map(kind=>({date,kind,entry:null,sleep:null,activities:[],weather:null,events:[],metrics:kind==='day'?[{code:'steps',label:'Skritt',value:6200,unit:'skritt',date,source:{provider:'demo'}},{code:'hrv',label:'HRV',value:45,unit:'ms',date,source:{provider:'demo'}}]:[]}));const data=endpoint==='session'?{user:{id:profile.userId,email:'synthetic@example.test'},profile,capabilities:{openai:false,garmin:false,frost:false},budget:{month:'2026-10',limitUsd:10,spentUsd:0,reservedUsd:0}}:endpoint==='history'?{days}:endpoint==='day'?days.find(day=>day.kind===url.searchParams.get('kind')):endpoint==='places'?{places:[],stays:[]}:{};await route.fulfill({json:{data}});});
 await page.goto('/history?from=2026-10-20&to=2026-10-20&source=demo&kind=night');await expect(page.getByRole('heading',{name:'Dagbok',exact:true})).toBeVisible();await expect(page.locator('article')).toHaveCount(1);
 const cardLink=page.locator('article').getByRole('link');await expect(cardLink).toHaveCount(1);const headingHref=await cardLink.getAttribute('href');expect(new URL(headingHref!,page.url()).searchParams.getAll('kind')).toEqual(['night']);
 await page.getByRole('tab',{name:'Utvikling',exact:true}).click();await page.getByRole('button',{name:'Velg målinger',exact:true}).click();await expect(page.getByRole('checkbox')).toHaveCount(2);await page.getByRole('checkbox').first().uncheck();await expect(page.getByRole('checkbox').first()).not.toBeChecked();
 await page.getByRole('tab',{name:'Datoer',exact:true}).click();await cardLink.click();await expect(page).toHaveURL(/\/history\/2026-10-20\?/);await expect(page.getByRole('heading',{name:'Natten til denne dagen',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Denne dagen',exact:true})).toBeVisible();await expect(page.locator('#night').getByLabel('Kort notat')).toBeVisible();await expect(page.locator('#day').getByLabel('Kort notat')).toBeVisible();await expect(page.getByRole('button',{name:/^Lagre (dag|natt)$/})).toHaveCount(0);
 await page.getByRole('link',{name:'Tilbake til dagboken'}).click();await expect(page).toHaveURL(/source=demo/);expect(new URL(page.url()).searchParams.getAll('kind')).toEqual(['night']);await expect(page.locator('article')).toHaveCount(1);
});

test('metric search retains selected choices and supports keyboard selection',async({page})=>{
 await page.route('**/api/**',async route=>{const endpoint=new URL(route.request().url()).pathname.slice(5);const metrics=Array.from({length:30},(_,i)=>({code:`synthetic-${i}`,label:`Syntetisk måling ${i}`,value:i,unit:'enhet',date,source:{provider:'demo'}}));const data=endpoint==='session'?{user:{id:profile.userId},profile,capabilities:{}}:endpoint==='history'?{days:[{date,kind:'day',entry:null,sleep:null,activities:[],weather:null,events:[],metrics}]}:{};await route.fulfill({json:{data}});});
 await page.setViewportSize({width:390,height:844});await page.goto('/history?from=2026-10-20&to=2026-10-20&source=demo');await expect(page.getByRole('tab',{name:'Utvikling'})).toHaveAttribute('aria-selected','true');await page.getByRole('button',{name:'Velg målinger',exact:true}).click();
 const search=page.getByRole('searchbox',{name:'Søk etter måling'});await search.fill('måling 29');await expect(page.getByRole('checkbox')).toHaveCount(3);await expect(page.getByRole('checkbox',{name:'Syntetisk måling 0 (enhet)'})).toBeChecked();
 const choice=page.getByRole('checkbox',{name:'Syntetisk måling 29 (enhet)'});await choice.focus();await page.keyboard.press('Space');await expect(choice).toBeChecked();
 await search.fill('ingen treff');await expect(page.getByRole('status').filter({hasText:'Ingen målinger samsvarer med søket.'})).toBeVisible();await expect(choice).toBeVisible();
 await search.clear();await expect(page.getByRole('checkbox')).toHaveCount(30);await expect(choice).toBeChecked();
});

test('empty source keeps day and night dates navigable',async({page})=>{
 await page.route('**/api/**',async route=>{const endpoint=new URL(route.request().url()).pathname.slice(5);const days=['day','night'].map(kind=>({date,kind,entry:null,sleep:null,activities:[],weather:null,events:[],metrics:kind==='night'?[{code:'sleep',label:'Søvn',value:0,unit:'s',date,source:{provider:'demo'}}]:[]}));const data=endpoint==='session'?{user:{id:profile.userId},profile,capabilities:{}}:endpoint==='history'?{days}:{};await route.fulfill({json:{data}});});
 await page.goto('/history?view=diary&from=2026-10-20&to=2026-10-20&source=manual');await expect(page.getByRole('status')).toContainText('Ingen registrerte opplysninger fra denne kilden');await expect(page.locator('article')).toHaveCount(1);await expect(page.locator('article').getByRole('link')).toHaveAttribute('href',/\/history\/2026-10-20/);await expect(page.getByText('Natten til',{exact:true})).toBeVisible();await expect(page.getByText('Dagen',{exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'Datakilde'}).click();await page.getByRole('option',{name:'Syntetisk demo'}).click();await expect(page.getByText('Ingen registrerte opplysninger fra denne kilden',{exact:false})).toHaveCount(0);
});

test('diary cards wrap by available width and navigate from the whole summary with native link controls',async({page})=>{
 await page.context().route('**/api/**',async route=>{const endpoint=new URL(route.request().url()).pathname.slice(5);const days=['night','day'].map(kind=>({date,kind,entry:null,sleep:null,activities:[],weather:null,events:[],metrics:[]}));const data=endpoint==='session'?{user:{id:profile.userId},profile,capabilities:{}}:endpoint==='history'?{days}:endpoint==='day'?days.find(day=>day.kind===new URL(route.request().url()).searchParams.get('kind')):endpoint==='places'?{places:[],stays:[]}:{};await route.fulfill({json:{data}});});
 await page.setViewportSize({width:1000,height:900});await page.goto(`/history?from=${date}&to=${date}&source=demo&kind=night`);
 const card=page.locator('article').first(),link=card.getByRole('link');await expect(link).toHaveCount(1);await expect(card.getByRole('button')).toHaveCount(0);
 const night=card.locator('[data-diary-period="night"]'),day=card.locator('[data-diary-period="day"]');
 await card.evaluate(node=>{node.style.width='600px';node.style.maxWidth='100%';});
 const wideNight=(await night.boundingBox())!,wideDay=(await day.boundingBox())!;expect(wideDay.x).toBeGreaterThan(wideNight.x);expect(wideDay.y).toBeCloseTo(wideNight.y,0);
 await card.evaluate(node=>{node.style.width='260px';});
 const narrowNight=(await night.boundingBox())!,narrowDay=(await day.boundingBox())!;expect(narrowDay.y).toBeGreaterThan(narrowNight.y);expect(narrowDay.x).toBeCloseTo(narrowNight.x,0);
 await link.focus();await expect(link).toBeFocused();await expect(link).toHaveCSS('outline-style','solid');
 const background=await link.evaluate(node=>getComputedStyle(node).backgroundColor);await link.hover();await expect.poll(()=>link.evaluate(node=>getComputedStyle(node).backgroundColor)).not.toBe(background);
 const popupPromise=page.context().waitForEvent('page');await link.click({modifiers:['Control']});const popup=await popupPromise;await popup.waitForURL(`**/history/${date}?**`);await popup.close();await expect(page).toHaveURL(/\/history\?/);
 await day.click();await expect(page).toHaveURL(new RegExp(`/history/${date}\\?`));expect(new URL(page.url()).searchParams.getAll('kind')).toEqual(['night']);
});

test('trend landing loads the light projection, aligns HRV measures, and offers a one-year window',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-25T12:00:00Z'));
 await page.route('**/api/**',async route=>{
   const endpoint=new URL(route.request().url()).pathname.slice(5);
   const night = {date,kind:'night',entry:null,sleep:null,activities:[],weather:null,events:[],metrics:[
     {date,code:'hrv_overnight',label:'Nattlig HRV',unit:'ms',value:41,source:{provider:'demo'}},
     {date,code:'hrv_7day',label:'HRV siste sju dager',unit:'ms',value:45,source:{provider:'demo'}},
   ]};
   const data=endpoint==='session'?{user:{id:profile.userId},profile,capabilities:{}}:endpoint==='history'?{days:[night]}:{};
   await route.fulfill({json:{data}});
 });
 const firstRequest=page.waitForRequest(req=>new URL(req.url()).searchParams.get('view')==='trends');
 await page.goto('/history');await firstRequest;
 await expect(page.getByRole('tab',{name:'Utvikling',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('heading',{name:'Pulsvariasjon (HRV)',exact:true})).toBeVisible();
 await expect(page.getByText('HRV gjennom natten',{exact:true})).toBeVisible();
 await expect(page.getByText('HRV, snitt siste 7 dager',{exact:true})).toBeVisible();
 await page.getByText('Vis måleverdier',{exact:false}).click();
 await expect(page.getByRole('table')).toContainText('41 ms');
 await expect(page.getByRole('table')).toContainText('45 ms');
 const yearRequest=page.waitForRequest(req=>new URL(req.url()).searchParams.get('from')==='2025-10-26');
 await page.getByRole('radio',{name:'12 måneder'}).click();
 await yearRequest;
 await expect(page.getByRole('heading',{name:'Pulsvariasjon (HRV)',exact:true})).toBeVisible();
 await page.getByRole('tab',{name:'Datoer',exact:true}).click();
 await expect(page.getByLabel('Finn en dag')).toBeVisible();
});

test("shows date-specific Garmin HRV ranges and leaves missing dates blank", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const days = [
    { date: "2026-10-19", value: 49, baseline: { lower: 40, upper: 56 } },
    { date, value: 50, baseline: null },
    { date: "2026-10-21", value: 53, baseline: { lower: 44, upper: 60 } },
  ].map(({ date, value, baseline }) => ({
    date, kind: "night", entry: null, sleep: null, activities: [], weather: null, events: [],
    metrics: [{ date, code: "hrv_7day", label: "HRV", unit: "ms", value, source: { provider: "garmin" } }],
    garminHrv: { status: "BALANCED", baseline },
  }));
  await page.route("**/api/**", async route => {
    const endpoint = new URL(route.request().url()).pathname.slice(5);
    const data = endpoint === "session" ? { user: { id: profile.userId }, profile, capabilities: {} }
      : endpoint === "history" ? { days } : {};
    await route.fulfill({ json: { data } });
  });
  await page.goto("/history?view=development&from=2026-10-19&to=2026-10-21&source=garmin");
  const chart = page.getByRole("application", { name: "Pulsvariasjon (HRV)" });
  const ranges = chart.locator(".recharts-bar-rectangle");
  await expect(ranges).toHaveCount(2);
  await ranges.first().hover();
  await expect(page.getByText("40–56 ms", { exact: true })).toBeVisible();
  await page.getByText("Vis måleverdier", { exact: false }).click();
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "Personlig normalområde" })).toBeVisible();
  await expect(table.getByRole("row").filter({ hasText: "49 ms" })).toContainText("40–56 ms");
  await expect(table.getByRole("row").filter({ hasText: "50 ms" })).toContainText("Mangler");
  await expect(table.getByRole("row").filter({ hasText: "53 ms" })).toContainText("44–60 ms");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(ranges).toHaveCount(2);
  await expect(chart).toBeVisible();
});
