import { expect, test, type Page } from "@playwright/test";
import type { DailyEntry, FactorLog, Place, SymptomLog, SleepingArrangement } from "../src/contracts";

// Independent synthetic UI fixtures; no private data, provider calls or database.
const owner = "11111111-1111-4111-8111-111111111111";
const placeId = "22222222-2222-4222-8222-222222222222";
const createdId = "33333333-3333-4333-8333-333333333333";
const versionId = "44444444-4444-4444-8444-444444444444";
async function setup(page: Page, factors: FactorLog[] = [], symptoms: SymptomLog[] = [], nightDefault?:SleepingArrangement) {
  const writes: string[] = [];
  const savedInputs: Record<string, unknown>[] = [];
  const places: Place[] = [{ id: placeId, name: "Syntetisk sted", latitude: null, longitude: null, timeZone: "Europe/Oslo", favorite: true, archived: false, version: 1 }];
  const entries = new Map<string, DailyEntry>();
  for (const kind of ["night", "day"] as const) if (factors.length || symptoms.length) entries.set(kind, { id: `synthetic-${kind}`, date: "2026-10-22", kind, note: "", factors, symptoms, placeId: null, rememberedLater: true, revision: 1, createdAt: "2026-10-22T12:00:00Z", updatedAt: "2026-10-22T12:00:00Z", source: { provider: "demo" }, timeZone: "Europe/Oslo" });
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.slice(5);
    if (request.method() !== "GET") writes.push(endpoint);
    let data: unknown = {};
    if (endpoint === "session") data = { user: { id: owner }, profile: { userId: owner, displayName: "Syntetisk registrering", timeZone: "Europe/Oslo", isDemo: false, mfaEnabled: false, aiConsent: false, autoLog: false,defaultSleepingArrangement:nightDefault??null }, capabilities: {} };
    if (endpoint === "places" && request.method() === "GET") data = { places, stays: [] };
    if (endpoint === "places/search") data = { results: [{ provider: "photon", featureId: "R:123456789", address: "Oslo, Norge", latitude: 59.91, longitude: 10.75, timeZone: "Europe/Oslo" }] };
    if (endpoint === "places/preview") return route.fulfill({ status: 503, json: { error: { code: "SYNTHETIC_MAP", message: "Kart er utilgjengelig i syntetisk test." } } });
    if (endpoint === "places" && request.method() === "POST") {
      const input = request.postDataJSON(); const saved: Place = { ...input, id: createdId, version: 1, archived: false, timeZone: "Europe/Oslo" }; places.push(saved); data = saved;
    }
    if (endpoint === "day" && request.method() === "PUT") {
      const input = request.postDataJSON(); savedInputs.push(input); const saved = { ...input, id: `synthetic-${input.kind}`, revision: (entries.get(input.kind)?.revision ?? 0) + 1, createdAt: "2026-10-22T12:00:00Z", updatedAt: "2026-10-22T12:00:00Z", source: { provider: "demo" }, timeZone: "Europe/Oslo" }; entries.set(input.kind, saved); data = saved;
    }
    if (endpoint === "day" && request.method() === "GET") {
      const kind = url.searchParams.get("kind")!;
      data = { date: url.searchParams.get("date"), kind, entry: entries.get(kind) ?? null, metrics: [], sleep: null, activities: [], weather: null, moon: null, events: [], registrationContext: { placeId: null, placeVersionId: null, timeZone: "Europe/Oslo", timeZoneSource: "profile", source: "unknown" }, stays: [{ id: "synthetic-old-stay", placeId, placeVersionId: versionId, startAt: "2026-10-21T18:00:00Z", endAt: "2026-10-22T10:00:00Z", kind: "night", confirmed: true, placeName: "Syntetisk historisk opphold", timeZone: "Europe/Oslo" }] };
      const createdDefault=places.find(place=>place.id===createdId&&place.isDefault);
      Object.assign(data as object, { personalFactors: [{ code: "custom_synthetic", label: "Syntetisk hurtigvalg", group: "Egne", periods: [kind] }] });
      if(nightDefault&&createdDefault)Object.assign(data as object,{registrationContext:{placeId:createdDefault.id,placeVersionId:versionId,timeZone:'Europe/Oslo',timeZoneSource:'place',source:'default'}});
    }
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto("/history/2026-10-22");
  await expect(page.locator("#night").getByRole("button", { name: /endre sted for natten$/ })).toBeVisible();
  return { writes, savedInputs, entries };
}

test("mobile night and day open on the title and reuse a personal factor without typing", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { savedInputs } = await setup(page);
  for (const kind of ["night", "day"]) {
    await page.locator("#" + kind).getByRole("button", { name: "Faktor", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Mulige påvirkningsfaktorer" });
    await expect(dialog.getByRole("heading", { name: "Mulige påvirkningsfaktorer" })).toBeFocused();
    const choice = dialog.getByRole("button", { name: /^Syntetisk hurtigvalg/ });
    await expect(choice).toBeInViewport();
    await choice.click();
    await dialog.getByRole("button", { name: "Lagre faktorer" }).click();
    await expect.poll(() => savedInputs.find(input => input.kind === kind)?.factors).toEqual([
      { code: "custom_synthetic", label: "Syntetisk hurtigvalg", value: true },
    ]);
  }
});

test("selecting multiple factors keeps an inline draft until one save", async ({ page }) => {
  const { savedInputs } = await setup(page);
  const day = page.locator("#day");
  await day.getByRole("button", { name: "Faktor", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Mulige påvirkningsfaktorer" });
  await dialog.getByRole("button", { name: /^Alkohol/ }).click();
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByLabel("Detaljer for Alkohol", {exact:true})).toHaveValue("");
  await dialog.getByRole("textbox", { name: "Detaljer for Alkohol", exact: true }).fill("Syntetisk mengde");
  await dialog.getByLabel("Søk etter faktor").fill("Syntetisk faktor to");
  await dialog.getByRole("button", { name: "Legg til «Syntetisk faktor to»", exact: true }).click();
  await dialog.getByLabel("Søk etter faktor").fill("Syntetisk faktor tre");
  await dialog.getByRole("button", { name: "Legg til «Syntetisk faktor tre»", exact: true }).click();
  expect(savedInputs).toHaveLength(0);
  await dialog.getByRole("button", { name: "Lagre faktorer", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => savedInputs.length).toBe(1);
  expect(savedInputs[0].factors).toMatchObject([{ code:"alcohol",value:"Syntetisk mengde" },{ label:"Syntetisk faktor to",value:true },{ label:"Syntetisk faktor tre",value:true }]);
  await expect(day.getByRole("button", { name: "Alkohol · Syntetisk mengde", exact: true })).toBeVisible();
});

test('an empty night keeps its suggested sleep default after a new daytime default place refreshes both cards',async({page})=>{
 await page.clock.install({time:new Date('2026-10-22T10:00:00Z')});
 const {savedInputs}=await setup(page,[],[],'shared_bed');const night=page.locator('#night'),day=page.locator('#day');
 const sleep=night.getByRole('button',{name:/endre soveforhold for natten/});await expect(sleep).toHaveText('Delt seng');expect(savedInputs).toHaveLength(0);
 await day.getByRole('button',{name:/endre sted for dagen$/}).click();await page.getByRole('dialog',{name:'Hvor var du?',exact:true}).getByRole('combobox',{name:'Velg sted',exact:true}).click();
 await page.getByRole('option',{name:'Legg til sted',exact:true}).click();const editor=page.getByRole('dialog',{name:'Nytt sted',exact:true});
 await editor.getByLabel('Søk etter sted').fill('Oslo');await editor.getByRole('option',{name:'Oslo, Norge',exact:true}).click();await editor.getByLabel('Navn',{exact:true}).fill('Syntetisk oppdatert standardsted');await editor.getByRole('switch',{name:'Bruk som standardsted'}).click();await editor.getByRole('button',{name:'Lagre sted',exact:true}).click();await expect(editor).toHaveCount(0);
 await expect(night.getByRole('button',{name:/endre sted for natten$/})).toContainText('Syntetisk oppdatert standardsted');
 await expect(sleep).toHaveText('Delt seng');expect(savedInputs.filter(input=>input.kind==='night')).toHaveLength(0);
 await night.getByRole('radio',{name:'Middels',exact:true}).click();await expect.poll(()=>savedInputs.find(input=>input.kind==='night')?.sleepingArrangement).toBe('shared_bed');
});

test("factor badges flow across the section, distinguish details and retain inline save feedback", async ({ page }) => {
  const {savedInputs}=await setup(page,[{code:"one",label:"Syntetisk A",value:true},{code:"two",label:"Syntetisk B",value:true},{code:"three",label:"Syntetisk C",value:true},{code:"detail",label:"Syntetisk detaljfaktor",value:"En separat detaljlinje"}]);
  const night=page.locator("#night");
  await page.setViewportSize({width:1555,height:1100});
  const badges=night.locator(".factor-list > button");
  const positions=await badges.evaluateAll(nodes=>nodes.slice(0,3).map(node=>node.getBoundingClientRect().top));
  expect(Math.max(...positions)-Math.min(...positions)).toBeLessThan(1);
  const detail=night.getByRole("button",{name:"Syntetisk detaljfaktor · En separat detaljlinje",exact:true});
  const hierarchy=await detail.evaluate(node=>{
    const text=node.querySelector('[data-slot="factor-detail"]')!;
    const label=text.previousElementSibling!;
    return {labelBottom:label.getBoundingClientRect().bottom,detailTop:text.getBoundingClientRect().top,labelWeight:Number(getComputedStyle(label).fontWeight),detailWeight:Number(getComputedStyle(text).fontWeight)};
  });
  expect(hierarchy.detailTop).toBeGreaterThanOrEqual(hierarchy.labelBottom);
  expect(hierarchy.detailWeight).toBeLessThan(hierarchy.labelWeight);
  await expect(night.locator(".journal-undo")).toHaveCount(0);
  await expect(night.getByText(/Sist endret/)).toHaveCount(0);
  await expect(night.getByText(/Valg lagres automatisk/)).toHaveCount(0);
  const status = night.getByRole("status");
  await expect(status).toHaveText("Lagret");
  await night.getByRole("radio",{name:"Middels",exact:true}).click();
  await expect.poll(()=>savedInputs.length).toBe(1);
  expect(savedInputs[0]).toMatchObject({ kind: "night", quality: 3 });
  await expect(status).toHaveText("Lagret");
  for(const theme of ["light","dark","system"]){
    await page.evaluate(value=>localStorage.setItem("theme",value),theme);await page.emulateMedia({colorScheme:theme==="light"?"light":"dark"});await page.reload();
    for(const width of [390,1555]){
      await page.setViewportSize({width,height:1000});await expect(detail).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await page.screenshot({path:test.info().outputPath(`badge-layout-${width}-${theme}.png`),fullPage:true});
    }
  }
});

test("the last place option creates a place and returns focus without creating a dated stay", async ({ page }) => {
  const { writes } = await setup(page);
  const badge = page.locator("#night").getByRole("button", { name: /endre sted for natten$/ });
  await badge.click();
  const parent = page.getByRole("dialog", { name: "Hvor sov du?", exact: true });
  await expect(parent.getByRole("button", { name: "Registrer opphold", exact: true })).toHaveCount(0);
  await expect(parent.getByText(/^Tidssone:/)).toHaveCount(0);
  const select = parent.getByRole("combobox", { name: "Velg sted", exact: true });
  await select.click();
  await expect(page.getByRole("option").last()).toHaveText("Legg til sted");
  await page.getByRole("option", { name: "Legg til sted", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Nytt sted", exact: true });
  await expect(editor.getByLabel("Søk etter sted")).toBeFocused();
  await page.keyboard.press("Escape"); await expect(editor).toHaveCount(0); await expect(select).toBeFocused();
  await select.click(); await page.getByRole("option", { name: "Legg til sted", exact: true }).click();
  await editor.getByLabel("Søk etter sted").fill("Oslo");
  await editor.getByRole("option", { name: "Oslo, Norge", exact: true }).click();
  await editor.getByLabel("Navn", { exact: true }).fill("Syntetisk nytt registreringssted");
  await editor.getByRole("button", { name: "Lagre sted", exact: true }).click();
  await expect(editor).toHaveCount(0); await expect(parent).toHaveCount(0);
  await expect(badge).toContainText("Syntetisk nytt registreringssted"); await expect(badge).toBeFocused();
  expect(writes).toContain("places"); expect(writes).not.toContain("stays");
});

test("saving a new place locks its draft until the response and restores registration focus", async ({ page }) => {
  const { writes } = await setup(page);
  let release = () => {}; let held = false;
  let submitted: Record<string, unknown> | undefined;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/places", async route => {
    if (route.request().method() === "POST") {
      submitted = route.request().postDataJSON(); held = true; await pending;
    }
    await route.fallback();
  });
  try {
    const badge = page.locator("#night").getByRole("button", { name: /endre sted for natten$/ });
    await badge.click();
    await page.getByRole("dialog", { name: "Hvor sov du?", exact: true }).getByRole("combobox", { name: "Velg sted", exact: true }).click();
    await page.getByRole("option", { name: "Legg til sted", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Nytt sted", exact: true });
    const search = editor.getByLabel("Søk etter sted");
    const name = editor.getByLabel("Navn", { exact: true });
    const favorite = editor.getByRole("switch", { name: "Lagre som favoritt" });
    const defaultPlace = editor.getByRole("switch", { name: "Bruk som standardsted" });
    await search.fill("Oslo");
    await editor.getByRole("option", { name: "Oslo, Norge", exact: true }).click();
    await name.fill("Syntetisk første sted");
    await favorite.click(); await defaultPlace.click();
    await editor.getByRole("button", { name: "Lagre sted", exact: true }).click();
    await expect.poll(() => held).toBe(true);
    await expect(search).toBeDisabled(); await expect(name).toBeDisabled();
    await expect(favorite).toBeDisabled(); await expect(defaultPlace).toBeDisabled();
    await expect(editor.getByRole("button", { name: "Lagrer …", exact: true })).toBeDisabled();
    await page.keyboard.type("Senere tastetrykk"); await page.keyboard.press("Escape");
    await expect(editor).toBeVisible(); await expect(name).toHaveValue("Syntetisk første sted");
    expect(submitted).toMatchObject({ name: "Syntetisk første sted", latitude: 59.91, longitude: 10.75, favorite: false, isDefault: true });
    release();
    await expect(editor).toHaveCount(0);
    await expect(badge).toContainText("Syntetisk første sted"); await expect(badge).toBeFocused();
    expect(writes.filter(endpoint => endpoint === "places")).toHaveLength(1);
    expect(writes).not.toContain("stays");
  } finally { release(); }
});

test("saved factor edits require confirmation and cancel preserves legacy answers", async ({ page }) => {
  const { savedInputs } = await setup(page, [{ code:"custom_synthetic",label:"Syntetisk faktor",value:"Syntetisk detalj" },{ code:"legacy",label:"Syntetisk eldre",value:null }]);
  const night=page.locator("#night"), dialog=page.getByRole("dialog",{name:"Mulige påvirkningsfaktorer"});
  await night.getByRole("button",{name:"Syntetisk faktor · Syntetisk detalj",exact:true}).click();
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); expect(savedInputs).toHaveLength(0);
  await night.getByRole("button",{name:"Syntetisk faktor · Syntetisk detalj",exact:true}).click();
  await dialog.getByLabel("Detaljer for Syntetisk faktor",{exact:true}).fill("Syntetisk endring");
  await page.keyboard.press("Tab"); expect(savedInputs).toHaveLength(0);
  const prompts:string[]=[];page.on("dialog",async d=>{prompts.push(d.type());await d.dismiss();});
  await dialog.getByRole("button",{name:"Avbryt",exact:true}).click();
  await expect(dialog).toHaveCount(0);expect(savedInputs).toHaveLength(0);expect(prompts).toEqual([]);
  await night.getByRole("button",{name:"Syntetisk eldre · ukjent",exact:true}).click();
  await expect(dialog).toContainText("Tidligere registrert: Husker ikke");
  await dialog.getByRole("button",{name:"Lagre faktorer",exact:true}).click();expect(savedInputs).toHaveLength(0);
});

test("factor text can return to its original value while the first batch is still saving", async ({ page }) => {
  const { savedInputs } = await setup(page,[{code:"custom_synthetic",label:"Syntetisk faktor",value:"Syntetisk A"}]);
  let release=()=>{};let held=false;const pending=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/day",async route=>{if(route.request().method()==="PUT"&&!held){held=true;await pending;}await route.fallback();});
  try {
    const badge=page.locator("#night").getByRole("button",{name:/^Syntetisk faktor ·/});
    await badge.click();const dialog=page.getByRole("dialog",{name:"Mulige påvirkningsfaktorer"});
    await dialog.getByLabel("Detaljer for Syntetisk faktor",{exact:true}).fill("Syntetisk B");
    await dialog.getByRole("button",{name:"Lagre faktorer",exact:true}).click();await expect.poll(()=>held).toBe(true);
    await badge.click();await dialog.getByLabel("Detaljer for Syntetisk faktor",{exact:true}).fill("Syntetisk A");
    await dialog.getByRole("button",{name:"Lagre faktorer",exact:true}).click();release();
    await expect.poll(()=>savedInputs.length).toBe(2);
    expect(savedInputs.map(saved=>(saved.factors as FactorLog[])[0].value)).toEqual(["Syntetisk B","Syntetisk A"]);
  }finally{release();}
});

test("long factor labels, values and symptoms stay within mobile, desktop and enlarged text layouts", async ({ page }) => {
  const label = `Syntetisk${"langfaktor".repeat(10)}`;
  const value = "Syntetisk detalj ".repeat(20);
  await setup(page, [{ code: "custom_synthetic", label, value }], [{ code: "synthetic_symptom", label: `Syntetisk${"langtsymptom".repeat(9)}`, severity: 3 }]);
  await expect(page.locator("#night").getByRole("button", { name: `${label} · ${value}`.trim(), exact: true })).toBeVisible();
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const textScale of [1, 2]) {
      await page.evaluate(scale => { document.documentElement.style.fontSize = `${16 * scale}px`; }, textScale);
      const overflow = await page.evaluate(() => Array.from(document.querySelectorAll("body *")).filter(node => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 12).map(node => ({ tag: node.tagName, cls: node.className, width: node.getBoundingClientRect().width, text: node.textContent?.slice(0, 70) })));
      await page.screenshot({ path: test.info().outputPath(`badges-${width}-${textScale}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify({ width, textScale, overflow })).toBe(true);
      const badges = page.locator("#night .factor-list > button");
      for (const badge of await badges.all()) {
        const box = await badge.boundingBox(); expect(box).not.toBeNull();
        const period = await page.locator("#night").boundingBox();
        expect(box!.x + box!.width).toBeLessThanOrEqual(period!.x + period!.width);
      }
    }
  }
});

test("a revision conflict preserves an open factor draft until the journal comparison", async ({ page }) => {
  const { entries } = await setup(page, [{ code:"custom_synthetic",label:"Syntetisk faktor",value:"Syntetisk A" }]);
  let release=()=>{};let attempts=0;const pending=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/day",async route=>{
    if(route.request().method()==="PUT"){
      attempts++;await pending;
      await route.fulfill({status:409,json:{error:{code:"REVISION_CONFLICT",message:"Syntetisk konflikt"}}});return;
    }await route.fallback();
  });
  try {
    const night=page.locator("#night");
    await night.getByRole("radio",{name:"Middels",exact:true}).click();await expect.poll(()=>attempts).toBe(1);
    await night.getByRole("button",{name:"Syntetisk faktor · Syntetisk A",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"Mulige påvirkningsfaktorer"});
    await dialog.getByLabel("Detaljer for Syntetisk faktor",{exact:true}).fill("Mitt syntetiske faktorutkast");
    entries.set("night",{...entries.get("night")!,revision:2,factors:[{code:"custom_synthetic",label:"Syntetisk faktor",value:"Annen syntetisk endring"}]});
    release();await expect(night).toContainText("En nyere versjon er lagret");
    await expect(dialog.getByLabel("Detaljer for Syntetisk faktor",{exact:true})).toHaveValue("Mitt syntetiske faktorutkast");
    await dialog.getByRole("button",{name:"Lagre faktorer",exact:true}).click();
    await expect(dialog).toHaveCount(0);expect(attempts).toBe(1);
    await night.getByRole("button",{name:"Sammenlign med lagret versjon",exact:true}).click();
    const comparison=page.getByRole("dialog",{name:"Sammenlign registreringene"});
    await expect(comparison).toContainText("Mitt syntetiske faktorutkast");await expect(comparison).toContainText("Annen syntetisk endring");
    await comparison.getByRole("button",{name:"Last inn lagret versjon",exact:true}).click();expect(attempts).toBe(1);
    await expect(night.getByRole("button",{name:"Syntetisk faktor · Annen syntetisk endring",exact:true})).toBeVisible();
  }finally{release();}
});
