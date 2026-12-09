import { test, expect, type Page } from "@playwright/test";
import type { ClinicalRecord, ProfileView } from "@/contracts";

// Independent, explicitly synthetic records. No private imports or provider calls.
const syntheticProfile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk profil", timeZone: "Europe/Oslo", isDemo: false, aiConsent: false, autoLog: false, mfaEnabled: false };
const record = (id: string, kind: string, name: string, extra: Partial<ClinicalRecord> = {}): ClinicalRecord => ({ id, kind, name, notes: "Syntetisk opplysning", source: { provider: "manual" }, revision: 1, ...extra });
async function expandSection(page:Page,title:string){const trigger=page.getByRole('heading',{name:title,exact:true}).getByRole('button');if(await trigger.getAttribute('aria-expanded')==='false')await trigger.click();}

async function setup(page: Page, initial: ClinicalRecord[] = [], conflict = false, pendingImport?: ClinicalRecord, url = "/health") {
  let records = [...initial]; const writes: Record<string, unknown>[] = [];
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname.slice(5); const method = route.request().method();
    let data: unknown = {};
    if (path === "session") data = { user: { id: syntheticProfile.userId }, profile: syntheticProfile, capabilities: {} };
    if (path === "profile") data = { profile: syntheticProfile, conditions: records.filter(r => r.kind === "condition"), regimens: records.filter(r => r.kind === "regimen"), labResults: records.filter(r => r.kind === "lab"), goals: records.filter(r => r.kind === "goal"), preferences: records.filter(r => r.kind === "preference"), archive: records.filter(r => r.kind === "archive") } satisfies ProfileView;
    if (path === "events") data = { events: [] };
    if (path.startsWith("health-records/") && method === "GET") {
      const current = records.find(r => r.id === path.split("/")[1])!;
      data = { record: current, pendingImport: pendingImport ? { record: pendingImport } : null, history: [{ revision: 1, knownAt: "2026-10-01T12:00:00Z", record: { ...current, name: "Syntetisk originalnavn" } }] };
    }
    if (path === "health-records" && method === "POST" || path.startsWith("health-records/") && method === "PATCH") {
      const input = route.request().postDataJSON(); writes.push(input);
      if (conflict && method === "PATCH") {
        records = records.map(r => ({ ...r, revision: 2, notes: "Syntetisk endring fra en annen økt" }));
        await route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Opplysningen er endret i en annen økt." } } }); return;
      }
      const id = method === "POST" ? `synthetic-${writes.length}` : path.split("/")[1];
      const previous = records.find(r => r.id === id);
      const metadata = Object.fromEntries(["goalCategory", "preferenceStance", "preferencePriority", "severity", "frequency", "intakeTime", "startedOn", "stoppedOn"].filter(key => input[key] !== undefined).map(key => [key, input[key]]));
      const saved = record(id, input.kind ?? previous!.kind, input.name ?? previous!.name, { ...previous, ...input, revision: Number(input.expectedRevision ?? 0) + 1, details: { ...previous?.details, ...metadata, ...(input.kind === "regimen" && input.dose !== undefined ? { dose: input.dose } : {}) }, ...(input.kind === "regimen" ? { value: input.dose } : {}) });
      records = [...records.filter(r => r.id !== id), saved]; data = saved;
    }
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  await page.goto(url); return writes;
}

test("explicit profile cancellation discards edits without a second confirmation",async({page})=>{
  const writes=await setup(page,[record("cancel","condition","Syntetisk avbryt")]);const prompts:string[]=[];
  page.on("dialog",async dialog=>{prompts.push(dialog.type());await dialog.dismiss();});
  const trigger=page.getByRole("button",{name:"Rediger Syntetisk avbryt",exact:true});await trigger.click();
  const editor=page.getByRole("dialog",{name:"Rediger opplysning",exact:true});
  await editor.getByLabel("Navn",{exact:true}).fill("Syntetisk forkastet navn");
  await editor.getByRole("button",{name:"Avbryt",exact:true}).click();
  await expect(editor).toHaveCount(0);await expect(trigger).toBeFocused();expect(prompts).toEqual([]);expect(writes).toEqual([]);
  await trigger.click();await expect(editor.getByLabel("Navn",{exact:true})).toHaveValue("Syntetisk avbryt");
});

test("condition facts edit explicitly, keep unconfirmed dates separate and clear canonical facts",async({page})=>{
  const writes=await setup(page,[record("condition","condition","Syntetisk tilstand",{details:{severity:"Moderat",startedOn:"2026-01-02",stoppedOn:"2026-02-01",original:{severity:"old",started_on:"unknown legacy date"}}})]);
  const card=page.getByRole("article",{name:"Syntetisk tilstand",exact:true});
  await expect(card).toContainText("Alvorlighetsgrad");await expect(card.getByText("Kilde og historikk",{exact:true})).toHaveCount(0);
  await card.getByRole("button",{name:"Rediger Syntetisk tilstand",exact:true}).click();
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("slider",{name:"Alvorlighetsgrad",exact:true})).toHaveAttribute("aria-valuetext","Moderat");
  await dialog.getByLabel("Startdato (valgfritt)",{exact:true}).fill("2026-03-01");
  await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();
  await expect(dialog).toContainText("Sluttdato må være etter eller lik startdato.");expect(writes).toHaveLength(0);
  await dialog.getByLabel("Sluttdato (valgfritt)",{exact:true}).fill("2026-04-01");
  await dialog.locator('[data-slot="field-set"]').filter({has:page.getByRole("slider",{name:"Alvorlighetsgrad",exact:true})}).getByRole("button",{name:"Ikke oppgitt",exact:true}).click();
  await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes[0]).toMatchObject({startedOn:"2026-03-01",stoppedOn:"2026-04-01",severity:null,expectedRevision:1});
});

test("clinical sliders confirm only explicit selections and period editors omit generic dates",async({page})=>{
  const writes=await setup(page,[record("condition","condition","Syntetisk radioopplysning",{date:"2020-01-01",details:{original:{severity:"moderate",frequency:"unclear synthetic frequency"}}})]);
  await page.getByRole("button",{name:"Rediger Syntetisk radioopplysning",exact:true}).click();
  const dialog=page.getByRole("dialog");
  const severity=dialog.getByRole("slider",{name:"Alvorlighetsgrad",exact:true});
  const frequency=dialog.getByRole("slider",{name:"Hyppighet",exact:true});
  await expect(severity).toHaveAttribute("aria-valuemax","3");
  await expect(severity).toHaveAttribute("aria-valuetext","Ikke oppgitt");
  await expect(dialog).toContainText("moderate");
  await expect(dialog.getByRole("button",{name:"Bekreft opplysning",exact:true})).toHaveCount(0);
  await expect(dialog.getByLabel("Dato (valgfritt)",{exact:true})).toHaveCount(0);
  await severity.focus();await page.keyboard.press("ArrowRight");
  await frequency.focus();await page.keyboard.press("ArrowRight");await page.keyboard.press("ArrowRight");
  await expect(severity).toHaveAttribute("aria-valuetext","Moderat");
  await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes[0]).toMatchObject({severity:"Moderat",frequency:"Ofte",expectedRevision:1});
  expect(writes[0]).not.toHaveProperty("date");
  await expect(page.getByRole("button",{name:"Rediger Syntetisk radioopplysning",exact:true})).toBeFocused();
});

test("a source value matching a slider label still needs explicit confirmation and stays readable on mobile",async({page})=>{
  const writes=await setup(page,[record("condition","condition","Syntetisk ubekreftet valg",{details:{original:{severity:"Moderat",frequency:"Daglig"}}})]);
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:950});
    await page.getByRole("button",{name:"Rediger Syntetisk ubekreftet valg",exact:true}).click();
    const dialog=page.getByRole("dialog");
    const severity=dialog.getByRole("slider",{name:"Alvorlighetsgrad",exact:true});
    await expect(severity).toHaveAttribute("aria-valuetext","Ikke oppgitt");
    expect(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:`.local/badges-clinical-sliders/clinical-editor-${width}.png`,fullPage:false});
    if(width===390){await dialog.getByRole("button",{name:"Avbryt",exact:true}).click();continue;}
    await severity.focus();await page.keyboard.press("ArrowRight");
    await expect(severity).toHaveAttribute("aria-valuetext","Moderat");
    await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  }
  expect(writes).toHaveLength(1);expect(writes[0]).toMatchObject({severity:"Moderat"});expect(writes[0]).not.toHaveProperty("frequency");
});

test("regimen frequency uses fixed choices and preserves unmatched history on an unrelated edit",async({page})=>{
  const writes=await setup(page,[record("regimen","regimen","Syntetisk radiomedisin",{subtype:"medication",date:"2020-01-01",details:{frequency:"synthetic legacy schedule",intakeTime:"Syntetisk kjent inntak"}})],false,undefined,"/health?section=medications");
  await expandSection(page,'Medisiner');
  await page.getByRole("button",{name:"Rediger Syntetisk radiomedisin",exact:true}).click();
  let dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("slider",{name:"Hyppighet",exact:true})).toHaveAttribute("aria-valuemax","3");
  await expect(dialog).toContainText("synthetic legacy schedule");
  await expect(dialog.getByLabel("Dato (valgfritt)",{exact:true})).toHaveCount(0);
  await dialog.getByLabel("Notat",{exact:true}).fill("Syntetisk uavhengig rettelse");
  await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes[0]).not.toHaveProperty("frequency");expect(writes[0]).not.toHaveProperty("date");
  await page.getByRole("button",{name:"Rediger Syntetisk radiomedisin",exact:true}).click();dialog=page.getByRole("dialog");
  await dialog.getByRole("button",{name:"Ved behov",exact:true}).click();
  await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes[1]).toMatchObject({frequency:"Ved behov",expectedRevision:2});expect(writes[1]).not.toHaveProperty("date");
});

test("editing a legacy note does not silently confirm original facts or dates",async({page})=>{
  const writes=await setup(page,[record("condition","condition","Syntetisk gammel tilstand",{details:{original:{severity:"unclear synthetic severity",started_on:"spring 2020"}}})]);
  await page.getByRole("button",{name:"Rediger Syntetisk gammel tilstand",exact:true}).click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("spring 2020");await expect(dialog.getByLabel("Startdato (valgfritt)",{exact:true})).toHaveValue("");
  await dialog.getByLabel("Notat",{exact:true}).fill("Syntetisk uavhengig rettelse");
  await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes[0]).not.toHaveProperty("severity");expect(writes[0]).not.toHaveProperty("startedOn");
});

test("clinical sliders preserve pointer targets and explicitly confirm the first keyboard step",async({page})=>{
  const writes=await setup(page,[record("condition","condition","Syntetisk glidevalg",{details:{original:{severity:"Moderat",frequency:"unconfirmed synthetic frequency"}}})]);
  await page.getByRole("button",{name:"Rediger Syntetisk glidevalg",exact:true}).click();
  const dialog=page.getByRole("dialog");
  const severity=dialog.getByRole("slider",{name:"Alvorlighetsgrad",exact:true});
  const frequency=dialog.getByRole("slider",{name:"Hyppighet",exact:true});
  const clear=()=>dialog.locator('[data-slot="field-set"]').filter({has:page.getByRole("slider",{name:"Alvorlighetsgrad",exact:true})}).getByRole("button",{name:"Ikke oppgitt",exact:true});
  await severity.focus();await page.keyboard.press("Enter");
  await expect(severity).toHaveAttribute("aria-valuetext","Mild");
  await clear().click();await severity.focus();await page.keyboard.press("Space");
  await expect(severity).toHaveAttribute("aria-valuetext","Mild");
  await clear().click();
  await severity.click();await expect(severity).toHaveAttribute("aria-valuetext","Mild");await clear().click();
  const severityTrack=dialog.locator('[data-slot="slider"]').filter({has:page.getByRole("slider",{name:"Alvorlighetsgrad",exact:true})});
  const trackBounds=await severityTrack.boundingBox();expect(trackBounds).not.toBeNull();
  await severityTrack.click({position:{x:trackBounds!.width-1,y:trackBounds!.height/2}});
  await expect(severity).toHaveAttribute("aria-valuetext","Alvorlig");
  await severityTrack.click({position:{x:1,y:trackBounds!.height/2}});
  await expect(severity).toHaveAttribute("aria-valuetext","Mild");
  const frequencyTrack=dialog.locator('[data-slot="slider"]').filter({has:page.getByRole("slider",{name:"Hyppighet",exact:true})});
  await frequencyTrack.click();await expect(frequency).toHaveAttribute("aria-valuetext","Ofte");
  await severity.focus();const thumbBounds=await severity.boundingBox();expect(thumbBounds).not.toBeNull();
  await page.mouse.move(thumbBounds!.x+thumbBounds!.width/2,thumbBounds!.y+thumbBounds!.height/2);await page.mouse.down();
  await page.mouse.move(trackBounds!.x+trackBounds!.width-1,trackBounds!.y+trackBounds!.height/2,{steps:5});await page.mouse.up();
  await expect(severity).toHaveAttribute("aria-valuetext","Alvorlig");
  await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes[0]).toMatchObject({severity:"Alvorlig",frequency:"Ofte"});
});

test("neutral sliders ignore outside releases, cancelled gestures and disabled input",async({page})=>{
  const writes=await setup(page,[record("condition","condition","Syntetisk urørt glidebryter",{details:{original:{severity:"unconfirmed synthetic severity"}}})]);
  let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/health-records/condition",async route=>{if(route.request().method()==="GET")await gate;await route.fallback();});
  await page.getByRole("button",{name:"Rediger Syntetisk urørt glidebryter",exact:true}).click();
  const dialog=page.getByRole("dialog");
  const severity=dialog.getByRole("slider",{name:"Alvorlighetsgrad",exact:true});
  const track=dialog.locator('[data-slot="slider"]').filter({has:page.getByRole("slider",{name:"Alvorlighetsgrad",exact:true})});
  try{
    await expect(track).toHaveAttribute("data-disabled","");
    await track.dispatchEvent("pointerup",{pointerId:40,isPrimary:true,button:0});
    await track.dispatchEvent("keydown",{key:"Enter"});
    await expect(severity).toHaveAttribute("aria-valuetext","Ikke oppgitt");
  }finally{release();}
  await expect(track).not.toHaveAttribute("data-disabled","");
  await track.dispatchEvent("pointerup",{pointerId:41,isPrimary:true,button:0});
  await expect(severity).toHaveAttribute("aria-valuetext","Ikke oppgitt");
  const thumbBounds=await severity.boundingBox();expect(thumbBounds).not.toBeNull();
  const titleBounds=await dialog.getByRole("heading",{name:"Rediger opplysning",exact:true}).boundingBox();expect(titleBounds).not.toBeNull();
  await page.mouse.move(titleBounds!.x+titleBounds!.width/2,titleBounds!.y+titleBounds!.height/2);await page.mouse.down();
  await page.mouse.move(thumbBounds!.x+thumbBounds!.width/2,thumbBounds!.y+thumbBounds!.height/2);await page.mouse.up();
  await expect(severity).toHaveAttribute("aria-valuetext","Ikke oppgitt");
  await page.mouse.move(thumbBounds!.x+thumbBounds!.width/2,thumbBounds!.y+thumbBounds!.height/2);await page.mouse.down();
  await severity.dispatchEvent("pointercancel",{pointerId:1,isPrimary:true});await page.mouse.up();
  await expect(severity).toHaveAttribute("aria-valuetext","Ikke oppgitt");
  await dialog.getByLabel("Notat",{exact:true}).fill("Syntetisk uavhengig endring");
  await dialog.getByRole("button",{name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);expect(writes[0]).not.toHaveProperty("severity");
});

test("clinical slider labels and tracks fit all themes and enlarged mobile text",async({page})=>{
  const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
  await setup(page,[record("condition","condition","Syntetisk visuell glidebryter",{details:{severity:"Alvorlig",frequency:"Daglig"}})]);
  for(const width of [390,1440])for(const theme of ["light","dark","system"] as const){
    await page.setViewportSize({width,height:1000});await page.emulateMedia({colorScheme:theme==="light"?"light":"dark"});
    await page.evaluate(value=>localStorage.setItem("theme",value),theme);await page.reload();
    await page.getByRole("button",{name:"Rediger Syntetisk visuell glidebryter",exact:true}).click();
    const dialog=page.getByRole("dialog");
    await expect(dialog.getByRole("slider",{name:"Alvorlighetsgrad",exact:true})).toHaveAttribute("aria-valuetext","Alvorlig");
    await expect(dialog.getByRole("slider",{name:"Hyppighet",exact:true})).toHaveAttribute("aria-valuetext","Daglig");
    await page.screenshot({path:`.local/badges-clinical-sliders/clinical-${width}-${theme}.png`});
    await page.evaluate(()=>{document.documentElement.style.fontSize="32px";});
    expect(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await dialog.getByRole("button",{name:"Avbryt",exact:true}).click();
  }
  expect(errors).toEqual([]);
});

test("health sidebar links select sections, survive reload and browser history", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setup(page, [record("supplement", "regimen", "Syntetisk tilskudd", { subtype: "supplement" }), record("food", "preference", "Syntetisk matvalg", { subtype: "food" })]);
  const menu = page.getByRole("navigation", { name: "Hovedmeny", exact: true });
  await page.goto('/health?section=supplements');
  await expect(page).toHaveURL(/section=supplements/);
  await expect(page.getByRole("tab", { name: "Medisiner og tilskudd", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(menu.getByRole("link", { name: "Medisiner og tilskudd", exact: true })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("heading", { name: "Kosttilskudd", exact: true })).toBeFocused();
  await expect(page.getByRole('button',{name:'Kosttilskudd',exact:true})).toHaveAttribute('aria-expanded','true');
  await expect(page.getByRole('button',{name:'Medisiner',exact:true})).toHaveAttribute('aria-expanded','false');
  await menu.getByRole("link", { name: "Preferanser", exact: true }).click();
  await expect(page).toHaveURL(/section=preferences/);
  await expect(page.getByRole("tab", { name: "Preferanser", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Medisiner og tilskudd", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Kosttilskudd", exact: true })).toBeFocused();
  await page.goto('/health?section=medications#health-medications');
  await expect(page.getByRole('heading',{name:'Medisiner',exact:true})).toBeFocused();
  await expect(page.getByRole('button',{name:'Medisiner',exact:true})).toHaveAttribute('aria-expanded','true');
  await page.goto('/health?section=medications');
  await page.reload();
  const regimenHeading=page.getByRole('heading',{name:'Medisiner og tilskudd',exact:true,level:2});
  const medicineGroup=page.getByRole('button',{name:'Medisiner',exact:true});
  await expect(regimenHeading).toBeFocused();
  await expect(medicineGroup).toHaveAttribute('aria-expanded','false');
  await expect(page.getByRole('button',{name:'Kosttilskudd',exact:true})).toHaveAttribute('aria-expanded','false');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await menu.getByRole("link", { name: "Medisiner og tilskudd", exact: true }).click();
  await expect(regimenHeading).toBeInViewport();
  await expect(regimenHeading).toBeFocused();
  await expect(medicineGroup).toHaveAttribute('aria-expanded','false');
  await menu.getByRole("link", { name: "Hendelser", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Hendelser", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Sykdom, skade og hendelser", exact: true })).toBeFocused();
});

for(const width of [360,390,595,1440])test(`events have their own deep-linked and keyboard-accessible tab at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:950});
  await setup(page,[],false,undefined,'/health?section=events');
  const events=page.getByRole('tab',{name:'Hendelser',exact:true}),conditions=page.getByRole('tab',{name:'Tilstander',exact:true});
  const heading=page.getByRole('heading',{name:'Sykdom, skade og hendelser',exact:true});
  await expect(events).toHaveAttribute('aria-selected','true');await expect(heading).toBeFocused();
  await expect(page.getByRole('tabpanel',{name:'Hendelser',exact:true})).toContainText('Sykdom, skade og hendelser');
  await expect(page.getByRole('region',{name:'Tilstander, allergier og begrensninger',exact:true})).toHaveCount(0);
  await events.focus();await events.press('Home');await expect(conditions).toHaveAttribute('aria-selected','true');await expect(conditions).toBeFocused();
  await expect(heading).toHaveCount(0);await expect(page.locator('#health-events')).toHaveCount(0);
  await conditions.press('ArrowRight');await expect(events).toHaveAttribute('aria-selected','true');await expect(events).toBeFocused();
  await expect(page).toHaveURL(/section=events/);
  await page.reload();await expect(heading).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.evaluate(()=>{document.documentElement.style.fontSize='32px';});
  const tabs=page.getByRole('tablist',{name:'Helseopplysninger',exact:true});await expect(tabs.getByRole('tab')).toHaveCount(6);
  for(const label of ['Tilstander','Hendelser','Medisiner og tilskudd','Prøvesvar','Mål','Preferanser'])await expect(tabs.getByRole('tab',{name:label,exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('switching to events keeps an unsaved preference draft when navigation is canceled',async({page})=>{
  await setup(page,[record('food','preference','Syntetisk ulagret preferanse',{subtype:'food'})],true,undefined,'/health?section=food');
  const card=page.getByRole('article',{name:'Syntetisk ulagret preferanse',exact:true});
  await card.getByRole('radio',{name:'Unngår',exact:true}).click();await expect(card).toContainText('Valget ditt er beholdt');
  const preferenceTrigger=page.getByRole('heading',{name:'Matpreferanser',exact:true}).getByRole('button');
  await preferenceTrigger.click();await expect(card).toBeHidden();await expect(page.getByRole('heading',{name:'Matpreferanser',exact:true})).toBeVisible();
  await preferenceTrigger.click();await expect(card.getByRole('radio',{name:'Unngår',exact:true})).toHaveAttribute('data-state','on');
  const events=page.getByRole('tab',{name:'Hendelser',exact:true});
  page.once('dialog',dialog=>dialog.dismiss());await events.click();
  await expect(page).toHaveURL(/section=preferences/);await expect(card.getByRole('radio',{name:'Unngår',exact:true})).toHaveAttribute('data-state','on');
  await expect(page.locator('#health-events')).toHaveCount(0);
  page.once('dialog',dialog=>dialog.accept());await events.click();
  await expect(events).toHaveAttribute('aria-selected','true');await expect(page).toHaveURL(/section=events/);
});

for(const width of [390,1440])test(`health subsections expand independently and retain visible actions at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:950});
  await setup(page,[record('food','preference','Syntetisk matinnhold',{subtype:'food'}),record('training','preference','Syntetisk treningsinnhold',{subtype:'training'}),record('medicine','regimen','Syntetisk medisininnhold',{subtype:'medication'}),record('supplement','regimen','Syntetisk tilskuddsinnhold',{subtype:'supplement'})],false,undefined,'/health?section=preferences');
  const preferencesHeading=page.getByRole('heading',{name:'Preferanser',exact:true,level:2});
  await expect(preferencesHeading).toBeVisible();await expect(preferencesHeading.getByRole('button')).toHaveCount(0);
  const food=page.getByRole('article',{name:'Syntetisk matinnhold',exact:true}),training=page.getByRole('article',{name:'Syntetisk treningsinnhold',exact:true});
  await expect(food).toBeHidden();await expect(training).toBeHidden();
  await expect(page.getByRole('region',{name:'Matpreferanser',exact:true}).getByText('1 opplysning',{exact:true})).toBeVisible();
  for(const title of ['Matpreferanser','Treningspreferanser'])await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Legg til matpreferanse',exact:true})).toBeVisible();
  await expandSection(page,'Matpreferanser');await expandSection(page,'Treningspreferanser');await expect(food).toBeVisible();await expect(training).toBeVisible();
  await page.getByRole('heading',{name:'Matpreferanser',exact:true}).getByRole('button').click();await expect(food).toBeHidden();await expect(training).toBeVisible();
  await page.getByRole('tab',{name:'Medisiner og tilskudd',exact:true}).click();
  const regimensHeading=page.getByRole('heading',{name:'Medisiner og tilskudd',exact:true,level:2});
  await expect(regimensHeading).toBeVisible();await expect(regimensHeading.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Medisiner',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Kosttilskudd',exact:true})).toBeVisible();
  await expect(page.getByRole('article',{name:'Syntetisk medisininnhold',exact:true})).toBeHidden();
  await expect(page.getByRole('article',{name:'Syntetisk tilskuddsinnhold',exact:true})).toBeHidden();
  await expandSection(page,'Kosttilskudd');await expect(page.getByRole('article',{name:'Syntetisk tilskuddsinnhold',exact:true})).toBeVisible();
  await expandSection(page,'Medisiner');await expect(page.getByRole('article',{name:'Syntetisk medisininnhold',exact:true})).toBeVisible();
  await expect(page.getByRole('article',{name:'Syntetisk tilskuddsinnhold',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const width of [360,1440])test(`canonical preferences and old subsection links remain usable at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:950});
  await setup(page,[],false,undefined,'/health?section=preferences');
  const tab=page.getByRole('tab',{name:'Preferanser',exact:true});
  await expect(tab).toHaveAttribute('aria-selected','true');await expect(page.getByRole('heading',{name:'Preferanser',exact:true})).toBeFocused();
  await expect(page.locator('main#main').getByRole('link',{name:'Treningsøkter',exact:true})).toHaveCount(0);
  const conditions=page.getByRole('tab',{name:'Tilstander',exact:true});await conditions.click();
  await expect(conditions).toHaveAttribute('aria-selected','true');await expect(page).toHaveURL(/section=conditions$/);
  await tab.click();await expect(tab).toHaveAttribute('aria-selected','true');await expect(page).toHaveURL(/section=preferences$/);
  for(const [alias,title] of [['food','Matpreferanser'],['training','Treningspreferanser']]){
    const historyLength=await page.evaluate(()=>window.history.length);
    await page.goto(`/health?section=${alias}`);await expect(page).toHaveURL(new RegExp(`section=preferences#health-${alias}$`));await expect(tab).toHaveAttribute('aria-selected','true');await expect(page.getByRole('heading',{name:title,exact:true})).toBeFocused();
    expect(await page.evaluate(()=>window.history.length)).toBe(historyLength+1);
    if(width===1440){
      const menu=page.getByRole('navigation',{name:'Hovedmeny',exact:true}),link=menu.getByRole('link',{name:'Preferanser',exact:true});
      await expect(link).toHaveAttribute('href','/health?section=preferences');await expect(link).toHaveAttribute('aria-current','location');
      for(const oldLabel of ['Matpreferanser','Treningspreferanser'])await expect(menu.getByRole('link',{name:oldLabel,exact:true})).toHaveCount(0);
      await link.click();await expect(page).toHaveURL(/section=preferences$/);await expect(page.getByRole('heading',{name:'Preferanser',exact:true})).toBeFocused();
    }
  }
});

test("goal groups use only explicit category metadata and editing categorizes a historical goal", async ({ page }) => {
  const writes = await setup(page, [record("training", "goal", "Syntetisk trening", { details: { goalCategory: "training" } }), record("food", "goal", "Syntetisk kosthold", { details: { goalCategory: "nutrition" } }), record("weight", "goal", "Syntetisk vekt", { details: { goalCategory: "weight" } }), record("legacy", "goal", "Syntetisk mål om trening fra eldre kilde")], false, undefined, "/health?section=goals");
  for (const title of ["Treningsmål", "Kostholdsmål", "Vektmål", "Andre eller ikke kategorisert"]) await expect(page.getByRole("region", { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole('heading',{name:'Mål',exact:true}).getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Legg til mål',exact:true})).toBeVisible();
  await expect(page.getByRole("region", { name: "Andre eller ikke kategorisert", exact: true })).toContainText("Syntetisk mål om trening fra eldre kilde");
  await expandSection(page,'Andre eller ikke kategorisert');
  expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "Rediger Syntetisk mål om trening fra eldre kilde", exact: true }).click();
  const dialog=page.getByRole("dialog");await dialog.getByRole("group", {name:"Måltype",exact:true}).getByRole("radio",{name:"Vektmål",exact:true}).click();
  await dialog.getByRole("button", {name:"Lagre opplysning",exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes[0]).toMatchObject({kind:"goal",goalCategory:"weight",expectedRevision:1});
  await expect(page.getByRole("region", { name: "Vektmål", exact: true })).toContainText("Syntetisk mål om trening fra eldre kilde");
  await page.screenshot({path:".local/health-metadata/goal-groups-desktop.png",fullPage:true});
});

test('health navigation distinguishes hover for selected and idle tabs in both themes',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});await setup(page);
  const tabs=page.getByRole('tablist',{name:'Helseopplysninger',exact:true});
  for(const theme of ['light','dark']){
    await page.evaluate(value=>localStorage.setItem('theme',value),theme);await page.reload();
    await expect(tabs.getByRole('tab',{name:'Tilstander',exact:true})).toHaveAttribute('aria-selected','true');
    for(const label of ['Tilstander','Hendelser','Medisiner og tilskudd','Prøvesvar','Mål','Preferanser']){
      const tab=tabs.getByRole('tab',{name:label,exact:true});await page.getByRole('heading',{name:'Helseprofil',exact:true}).hover();
      const resting=await tab.evaluate(node=>{const style=getComputedStyle(node);return `${style.backgroundColor}|${style.borderTopColor}`;});
      await tab.hover();
      await expect.poll(()=>tab.evaluate(node=>{const style=getComputedStyle(node);return `${style.backgroundColor}|${style.borderTopColor}`;})).not.toBe(resting);
    }
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  const selected=tabs.getByRole('tab',{name:'Tilstander',exact:true});await expect(selected).toHaveCSS('transition-duration','0s');
  await selected.focus();await selected.press('ArrowRight');await expect(tabs.getByRole('tab',{name:'Hendelser',exact:true})).toBeFocused();
});

test("preference badges save attitude and priority independently without changing clinical text",async({page})=>{
  const writes=await setup(page,[record("food","preference","Syntetisk preferanse",{subtype:"food",notes:"Syntetisk foretrekker høy prioritet i gammel tekst",details:{original:{preference:"avoid",priority:"high"}}})],false,undefined,"/health?section=food");
  const card=page.getByRole("article",{name:"Syntetisk preferanse",exact:true});
  await expect(card.getByRole("group",{name:"Holdning",exact:true}).getByRole("radio",{name:"Uavklart",exact:true})).toHaveAttribute("data-state","on");
  await card.getByRole("radio",{name:"Foretrekker",exact:true}).click();
  await expect.poll(()=>writes.length).toBe(1);expect(writes[0]).toEqual({operation:"preference-metadata",expectedRevision:1,preferenceStance:"prefer"});
  await card.getByRole("radio",{name:"Høy",exact:true}).click();
  await expect.poll(()=>writes.length).toBe(2);expect(writes[1]).toEqual({operation:"preference-metadata",expectedRevision:2,preferencePriority:"high"});
  await expect(page.getByText("Preferansevalget er lagret.",{exact:true}).first()).toBeVisible();
  await expect(card).toContainText("Syntetisk foretrekker høy prioritet i gammel tekst");
  for(const width of [390,1440]){await page.setViewportSize({width,height:950});for(const theme of ["light","dark","system"] as const){await page.evaluate(value=>localStorage.setItem("theme",value),theme);await page.emulateMedia({colorScheme:theme==="light"?"light":"dark"});await page.reload();await expect(card).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await card.scrollIntoViewIfNeeded();await page.screenshot({path:`.local/health-metadata/preferences-${width}-${theme}.png`,fullPage:false});}}
});

test("a preference badge conflict keeps the intended value and retries only after comparing newest",async({page})=>{
  const writes=await setup(page,[record("food","preference","Syntetisk konfliktpreferanse",{subtype:"food"})],true,undefined,"/health?section=food");
  const card=page.getByRole("article",{name:"Syntetisk konfliktpreferanse",exact:true});
  await card.getByRole("radio",{name:"Unngår",exact:true}).click();
  await expect(card.getByRole("radio",{name:"Unngår",exact:true})).toHaveAttribute("data-state","on");
  await expect(card).toContainText("Valget ditt er beholdt");
  await expect(card.getByRole("button",{name:"Rediger Syntetisk konfliktpreferanse",exact:true})).toBeDisabled();
  await card.getByRole("button",{name:"Hent nyeste preferanseverdier",exact:true}).click();
  await expect(card).toContainText("Nyeste lagrede verdier");
  await card.getByRole("button",{name:"Lagre mitt valg etter sammenligning",exact:true}).click();
  await expect.poll(()=>writes.length).toBe(2);expect(writes[1]).toEqual({operation:"preference-metadata",expectedRevision:2,preferenceStance:"avoid"});
});

test("a pending preference badge cannot open a full editor that a later response could discard",async({page})=>{
  await setup(page,[record("food","preference","Syntetisk treg preferanse",{subtype:"food"})],false,undefined,"/health?section=food");
  let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/health-records/food",async route=>{if(route.request().method()==="PATCH")await gate;await route.fallback();});
  const card=page.getByRole("article",{name:"Syntetisk treg preferanse",exact:true});
  try{await card.getByRole("radio",{name:"Foretrekker",exact:true}).click();await expect(card.getByText("Lagrer preferansevalget …",{exact:true})).toBeVisible();await expect(card.getByRole("button",{name:"Rediger Syntetisk treg preferanse",exact:true})).toBeDisabled();}finally{release();}
  await expect(card.getByRole("button",{name:"Rediger Syntetisk treg preferanse",exact:true})).toBeEnabled();
});

test("direct health links and tabs share state without hiding record values or notes", async ({ page }) => {
  await setup(page, [record("lab", "lab", "Syntetisk detaljert prøve", { value: 0, operator: "<", unit: "syntetisk enhet", date: "2026-10-01", notes: "Syntetisk første avsnitt.\n\nSyntetisk andre avsnitt." })], false, undefined, "/health?section=labs");
  const card = page.getByRole("article", { name: "Syntetisk detaljert prøve", exact: true });
  await expect(card).toBeHidden();
  await expandSection(page,'Uten gruppe');
  await expect(card.getByRole("heading", { name: "Syntetisk detaljert prøve", exact: true })).toBeVisible();
  await expect(card).toContainText("< 0 syntetisk enhet");
  await expect(card).toContainText("Syntetisk andre avsnitt.");
  await expect(card.getByText("Kilde og historikk", { exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Mål", exact: true }).click();
  await expect(page).toHaveURL(/section=goals/);
});

test("health cards and navigation remain readable across mobile, desktop and themes", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await setup(page, [record("condition", "condition", "Syntetisk opplysning med en lengre overskrift for layoutkontroll", { notes: "Syntetisk beskrivelse med nok tekst til å kontrollere lesebredden på både små og store skjermer.\n\nSyntetiske tilleggsopplysninger bevares i et eget avsnitt uten å endre innholdet." }), record("second", "condition", "Syntetisk annen opplysning")]);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const theme of ["light", "dark", "system"] as const) {
      await page.evaluate(value => { localStorage.setItem("theme", value); }, theme);
      await page.emulateMedia({ colorScheme: theme === "light" ? "light" : "dark" });
      await page.reload();
      const card = page.getByRole("article", { name: "Syntetisk opplysning med en lengre overskrift for layoutkontroll", exact: true });
      await expect(card).toBeVisible();
      await expect(card.getByText("Kilde og historikk", { exact: true })).toHaveCount(0);
      const bounds = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth, overflow: [...document.querySelectorAll('.clinical-card, .clinical-card button, .health-content [role="tablist"], .health-subnav a')].filter(element => { const rect = element.getBoundingClientRect(); return rect.width > 0 && (rect.left < -1 || rect.right > innerWidth + 1); }).length }));
      expect(bounds.scroll).toBeLessThanOrEqual(bounds.width); expect(bounds.overflow).toBe(0);
      await page.screenshot({ path: `.local/health-ui-refinement/health-${width}-${theme}.png`, fullPage: false });
      if (width === 1440) {
        const tabs = page.getByRole("tablist", { name: "Helseopplysninger" });
        await tabs.getByRole("tab", { name: "Tilstander", exact: true }).focus();
        await page.keyboard.press("ArrowRight");
        await expect(tabs.getByRole("tab", { name: "Hendelser", exact: true })).toBeFocused();
        await expect(tabs.getByRole("tab", { name: "Hendelser", exact: true })).toHaveAttribute("aria-selected", "true");
        await page.keyboard.press("ArrowRight");
        await expect(tabs.getByRole("tab", { name: "Medisiner og tilskudd", exact: true })).toBeFocused();
        await expect(tabs.getByRole("tab", { name: "Medisiner og tilskudd", exact: true })).toHaveAttribute("aria-selected", "true");
        await page.getByRole("navigation", { name: "Hovedmeny", exact: true }).getByRole("link", { name: "Tilstander", exact: true }).click();
        await expect(page).toHaveURL(/section=conditions/);
        await expect(card).toBeVisible();
      }
    }
  }
  expect(errors).toEqual([]);
});

test("all five health record tabs create and edit typed records with unknown dates and units", async ({ page }) => {
  const writes = await setup(page);
  await expect(page.getByRole("heading", { name: "Helseprofil", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Arkiv", exact: true })).toHaveCount(0);
  const cases = [
    ["Tilstander", "Legg til tilstand", "Syntetisk tilstand", "condition", undefined],
    ["Medisiner og tilskudd", "Legg til medisin", "Syntetisk medisin", "regimen", "medication"],
    ["Medisiner og tilskudd", "Legg til kosttilskudd", "Syntetisk tilskudd", "regimen", "supplement"],
    ["Prøvesvar", "Legg til prøvesvar", "Syntetisk prøve", "lab", undefined],
    ["Mål", "Legg til mål", "Syntetisk mål", "goal", undefined],
    ["Preferanser", "Legg til matpreferanse", "Syntetisk matønske", "preference", "food"],
    ["Preferanser", "Legg til treningspreferanse", "Syntetisk treningsønske", "preference", "training"],
  ];
  for (const [tab, action, name, kind, subtype] of cases) {
    await page.getByRole("tab", { name: tab!, exact: true }).click();
    await page.getByRole("button", { name: action!, exact: true }).click();
    const dialog = page.getByRole("dialog"); await dialog.getByLabel("Navn", { exact: true }).fill(name!);
    if (kind === "lab") { await dialog.getByLabel("Verdi", { exact: true }).fill("0,25"); await dialog.getByLabel("Sammenligningstegn", { exact: true }).fill("<"); }
    if (kind === "regimen") { await dialog.getByLabel("Dose", { exact: true }).fill("1/2"); await dialog.getByRole("slider",{name:"Hyppighet",exact:true}).focus(); await page.keyboard.press("ArrowRight"); }
    await dialog.getByRole("button", { name: "Lagre opplysning", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes.at(-1)).toMatchObject({ name, kind, ...(kind==="condition"||kind==="regimen"?{}:{date:null}), ...(subtype ? { subtype } : {}) });
    if(kind==='lab')await expandSection(page,'Uten gruppe');
    if(kind==='goal')await expandSection(page,'Andre eller ikke kategorisert');
    const subsection={medication:'Medisiner',supplement:'Kosttilskudd',food:'Matpreferanser',training:'Treningspreferanser'};
    if(subtype)await expandSection(page,subsection[subtype as keyof typeof subsection]);
    await page.getByRole("button", { name: `Rediger ${name}`, exact: true }).click();
    await page.getByRole("dialog").getByLabel("Notat", { exact: true }).fill("Syntetisk retting");
    await page.getByRole("dialog").getByRole("button", { name: "Lagre opplysning", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(writes.at(-1)).toMatchObject({ expectedRevision: 1, notes: "Syntetisk retting" });
    if (kind === "lab") expect(writes.at(-1)).toMatchObject({ value: "0,25", operator: "<", unit: null });
    if (kind === "regimen") { expect(writes.at(-1)).toMatchObject({ dose: "1/2", unit: null }); expect(writes.at(-1)).not.toHaveProperty("frequency"); }
  }
});

test("retired review information has no section or navigation entry", async ({ page }) => {
  await setup(page, [record("legacy", "regimen", "Syntetisk uavklart rutine", { details: { original: { dose: "ukjent", unit: null }, datesUnconfirmed: true } }), record("archive", "archive", "Syntetisk treningsplan"), record("lab", "lab", "Syntetisk allergiprøve", { value: "0,25", operator: "<", unit: null })]);
  await expect(page.getByRole("region", { name: "Opplysninger til gjennomgang", exact: true })).toHaveCount(0);
  await expect(page.getByText("Syntetisk uavklart rutine", {exact:true})).toHaveCount(0);
  await expect(page.getByText("Syntetisk treningsplan", {exact:true})).toHaveCount(0);
  await expect(page.getByRole("link", {name:"Til gjennomgang",exact:true})).toHaveCount(0);
  await page.getByRole("tab", { name: "Prøvesvar", exact: true }).click();
  await expandSection(page,'Uten gruppe');
  await expect(page.getByText("Syntetisk allergiprøve", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Tilstander", exact: true }).click();
  await expect(page.getByText("Syntetisk allergiprøve", { exact: true })).toHaveCount(0);
});

test("conflict keeps the local draft while latest version is fetched separately", async ({ page }) => {
  const writes = await setup(page, [record("goal", "goal", "Syntetisk mål", {details:{goalCategory:"training"}})], true);
  await page.getByRole("tab", { name: "Mål", exact: true }).click();
  await expandSection(page,'Treningsmål');
  await page.getByRole("button", { name: "Rediger Syntetisk mål", exact: true }).click();
  const dialog = page.getByRole("dialog"); await dialog.getByLabel("Notat", { exact: true }).fill("Mitt syntetiske utkast");
  await dialog.getByRole("radio",{name:"Vektmål",exact:true}).click();
  await dialog.getByRole("button", { name: "Lagre opplysning", exact: true }).click();
  await expect(dialog.getByLabel("Notat", { exact: true })).toHaveValue("Mitt syntetiske utkast");
  await dialog.getByRole("button", { name: "Hent nyeste versjon", exact: true }).click();
  await expect(dialog.getByText("Kilde og historikk",{exact:true}).locator("..")).toHaveJSProperty("open", false);
  await expect(dialog.getByRole("region",{name:"Nyeste lagrede versjon",exact:true}).getByText("Syntetisk endring fra en annen økt", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("region",{name:"Nyeste lagrede versjon",exact:true})).toContainText("Måltype: Treningsmål");
  await expect(dialog.getByRole("radio",{name:"Vektmål",exact:true})).toHaveAttribute("data-state","on");
  await expect(dialog.getByLabel("Notat", { exact: true })).toHaveValue("Mitt syntetiske utkast");
  expect(writes).toHaveLength(1);
  await dialog.getByRole("button", { name: "Avbryt", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("health editors fit mobile and keep a dirty draft when a route change is canceled", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await setup(page);
  await page.getByRole("button", { name: "Legg til tilstand", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Navn", { exact: true }).fill("Syntetisk ulagret tilstand");
  await expect(page.getByRole("dialog").getByText("Endringer er ikke lagret.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  page.once("dialog", d => d.dismiss()); await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog").getByLabel("Navn", { exact: true })).toHaveValue("Syntetisk ulagret tilstand");
});

test("retired unclassified entries cannot create a new review draft",async({page})=>{
 const writes=await setup(page,[record("legacy","regimen","Syntetisk uavklart opplysning"),record("condition","condition","Syntetisk beholdt tilstand")],false,undefined,"/health?section=review");
 await expect(page.getByRole("region",{name:"Opplysninger til gjennomgang",exact:true})).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Rediger Syntetisk uavklart opplysning",exact:true})).toHaveCount(0);
 await page.getByRole("button",{name:"Rediger Syntetisk beholdt tilstand",exact:true}).click();await page.getByRole("combobox",{name:"Plassering",exact:true}).click();
 await expect(page.getByRole("option",{name:"Behold til gjennomgang",exact:true})).toHaveCount(0);expect(writes).toEqual([]);
});

test("numeric zero stays numeric and a known unknown dose is not filled from a legacy value", async ({ page }) => {
  const writes = await setup(page, [record("zero", "lab", "Syntetisk nullverdi", { value: 0, operator: "<", unit: null }), record("unknown", "regimen", "Syntetisk ukjent dose", { subtype: "medication", value: 99, details: { dose: null } })]);
  await page.getByRole("tab", { name: "Prøvesvar", exact: true }).click();
  await expandSection(page,'Uten gruppe');
  await page.getByRole("button", { name: "Rediger Syntetisk nullverdi", exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel("Verdi", { exact: true })).toHaveValue("0");
  await page.getByRole("dialog").getByLabel("Notat", { exact: true }).fill("Syntetisk retting");
  await page.getByRole("dialog").getByRole("button", { name: "Lagre opplysning", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0); expect(writes[0]).toMatchObject({ value: 0, unit: null, operator: "<" });
  await page.getByRole("tab", { name: "Medisiner og tilskudd", exact: true }).click();
  await expandSection(page,'Medisiner');
  await page.getByRole("button", { name: "Rediger Syntetisk ukjent dose", exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel("Dose", { exact: true })).toHaveValue("");
  await page.getByRole("dialog").getByLabel("Notat", { exact: true }).fill("Syntetisk merknad");
  await page.getByRole("dialog").getByRole("button", { name: "Lagre opplysning", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0); expect(writes[1]).toMatchObject({ dose: null, unit: null });
});

test("a changed source proposal is visible and requires explicit review before retaining a correction", async ({ page }) => {
  const writes = await setup(page, [record("goal", "goal", "Syntetisk rettet mål", { needsReview: true })], false, record("goal", "goal", "Syntetisk kildeforslag", { notes: "Syntetisk ny kildeverdi" }));
  const review = page.getByRole("region", { name: "Opplysninger til gjennomgang", exact: true });
  await expect(review).toHaveCount(0);
  await page.getByRole("tab",{name:"Mål",exact:true}).click();
  await expandSection(page,'Andre eller ikke kategorisert');
  await page.getByRole("button", { name: "Rediger Syntetisk rettet mål", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("region", { name: "Forslag fra ny kildeinnlesing", exact: true })).toContainText("Syntetisk ny kildeverdi");
  await dialog.getByLabel("Notat", { exact: true }).fill("Syntetisk tillegg uten kildeavklaring");
  await dialog.getByRole("button", { name: "Lagre opplysning", exact: true }).click();
  await expect(dialog).toHaveCount(0); expect(writes[0]).not.toHaveProperty("reviewedImportConflict", true);
  await page.getByRole("button", { name: "Rediger Syntetisk rettet mål", exact: true }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Jeg har sammenlignet og vil beholde min rettelse", exact: true }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Lagre opplysning", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0); expect(writes[1]).toMatchObject({ reviewedImportConflict: true, expectedRevision: 2 });
});

test('long source proposal remains intact and fits the mobile editor',async({page})=>{
  const longText=`Syntetisk kildebeskrivelse\n\n${'syntetisk'.repeat(100)}`;
  await page.setViewportSize({width:390,height:844});
  await setup(page,[record('long','goal','Syntetisk langt mål',{needsReview:true})],false,record('long','goal','Syntetisk kildeforslag',{notes:longText}));
  await page.getByRole('tab',{name:'Mål',exact:true}).click();await expandSection(page,'Andre eller ikke kategorisert');await page.getByRole('button',{name:'Rediger Syntetisk langt mål'}).click();
  const proposal=page.getByRole('region',{name:'Forslag fra ny kildeinnlesing'});
  await expect(proposal.locator('p').filter({hasText:'Syntetisk kildebeskrivelse'})).toHaveText(longText);
  expect(await proposal.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
});

test('source export link preserves a dirty draft when navigation is canceled',async({page})=>{
  const writes=await setup(page,[record('source-draft','condition','Syntetisk kildeutkast',{details:{original:{account_id:'syntetisk skjult felt'}}})]);
  await page.getByRole('button',{name:'Rediger Syntetisk kildeutkast',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Rediger opplysning'});
  await editor.getByLabel('Notat',{exact:true}).fill('Syntetisk ulagret tekst');
  await editor.getByText('Kilde og historikk',{exact:true}).click();
  const exportLink=editor.getByRole('link',{name:'Gå til eksport av dine data'});
  await expect(exportLink).toHaveAttribute('href','/settings#dine-data');
  page.once('dialog',dialog=>dialog.dismiss());
  await exportLink.click();
  await expect(page).toHaveURL(/\/health(?:\?|$)/);
  await expect(editor.getByLabel('Notat',{exact:true})).toHaveValue('Syntetisk ulagret tekst');
  expect(writes).toEqual([]);
});
