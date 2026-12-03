import { test, expect, type Page } from "@playwright/test";
import type { HealthEvent } from "../src/contracts";
async function setup(page: Page, initial: HealthEvent[] = []) {
  const writes: Record<string, unknown>[] = [];
  const events: HealthEvent[] = [...initial];
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname.slice(5), method = route.request().method();
    let data: unknown = {};
    const profile = { userId: "11111111-1111-4111-8111-111111111111", timeZone: "Europe/Oslo", displayName: "Syntetisk bruker", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
    if (path === "session") data = { user: { id: profile.userId }, profile, capabilities: {} };
    if (path === "profile") data = { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] };
    if (path === "events" && method === "GET") data = { events, symptomDefinitions: [{ code: "synthetic_symptom", label: "Syntetisk symptom" }] };
    if (path === "events" && method === "POST" || path.startsWith("events/") && method === "PATCH") {
      const input = route.request().postDataJSON(); writes.push(input);
      const event = { ...input, id: "22222222-2222-4222-8222-222222222222", revision: (events[0]?.revision ?? 0) + 1, source: { provider: "demo" as const } };
      events.splice(0, events.length, event); data = event;
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/health?section=events");
  return { writes, events };
}
test("creates and edits structured events with catalog symptoms, factors and reported actions", async ({ page }) => {
  const { writes } = await setup(page);
  await page.getByRole("button", { name: "Legg til hendelse", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Legg til hendelse", exact: true });
  await editor.getByLabel("Tittel", { exact: true }).fill("Syntetisk episode");
  await editor.getByRole("button", { name: "Symptom", exact: true }).click();
  await editor.getByRole("button", { name: "Syntetisk symptom", exact: true }).click();
  await editor.getByRole("button", { name: "Faktor", exact: true }).click();
  const factors = page.getByRole("dialog", { name: "Mulige påvirkningsfaktorer" });
  await factors.getByLabel("Søk etter faktor").fill("Syntetisk påvirkning");
  await factors.getByRole("button", { name: "Legg til «Syntetisk påvirkning»", exact: true }).click();
  await factors.getByRole("button", { name: "Lagre faktorer", exact: true }).click();
  await editor.getByRole("button", { name: "Tiltak", exact: true }).click();
  await editor.getByLabel("Navn på tiltak 1").fill("Syntetisk hvile");
  await editor.getByLabel("Detaljer for tiltak 1").fill("Oppgitt av syntetisk testbruker");
  await editor.getByRole("button", { name: "Lagre hendelse", exact: true }).click();
  await expect(editor).toHaveCount(0);
  const card = page.getByRole("article", { name: "Syntetisk episode", exact: true });
  await expect(card).toContainText("Syntetisk symptom"); await expect(card).toContainText("Syntetisk påvirkning"); await expect(card).toContainText("Syntetisk hvile");
  expect(writes[0]).toMatchObject({ symptoms: [{ code: "synthetic_symptom", severity: null }], factors: [{ value: true }], actions: [{ title: "Syntetisk hvile" }] });
  await card.getByRole("button", { name: "Rediger hendelse", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Rediger hendelse", exact: true });
  await edit.getByLabel("Beskrivelse", { exact: true }).fill("Syntetisk oppdatering");
  await edit.getByRole("button", { name: "Lagre hendelse", exact: true }).click();
  await expect(card).toContainText("Syntetisk oppdatering"); expect(writes[1]).toMatchObject({ expectedRevision: 1 });
});

test("symptom strength changes preserve hidden historical details and can return to unknown",async({page})=>{
  const historicalNotes="Uavklart opprinnelig styrkeskala fra en syntetisk kilde.";
  const {writes}=await setup(page,[{id:"22222222-2222-4222-8222-222222222222",type:"other",title:"Syntetisk styrkekontroll",startDate:"2026-01-01",endDate:null,notes:"",symptoms:[{code:"synthetic_symptom",label:"Syntetisk symptom",severity:null,notes:historicalNotes}],factors:[],actions:[],source:{provider:"demo"},revision:1}]);
  await page.getByRole("article",{name:"Syntetisk styrkekontroll",exact:true}).getByRole("button",{name:"Rediger hendelse",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Rediger hendelse",exact:true});
  await expect(dialog.getByLabel(/Detaljer for symptom/)).toHaveCount(0);
  const slider=dialog.getByRole("slider",{name:"Styrke for Syntetisk symptom",exact:true});
  await expect(slider).toHaveAttribute("aria-valuetext","Ikke oppgitt");
  await slider.focus();await slider.press("End");await expect(slider).toHaveAttribute("aria-valuetext","5 av 5");
  await slider.press("Home");await slider.press("ArrowRight");await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext","3 av 5");
  await dialog.getByRole("button",{name:"Lagre hendelse",exact:true}).click();
  await expect(dialog).toHaveCount(0);expect(writes[0].symptoms).toMatchObject([{severity:3,notes:historicalNotes}]);
  await page.getByRole("article",{name:"Syntetisk styrkekontroll",exact:true}).getByRole("button",{name:"Rediger hendelse",exact:true}).click();
  const edit=page.getByRole("dialog",{name:"Rediger hendelse",exact:true});
  await expect(edit.getByRole("slider")).toHaveAttribute("aria-valuetext","3 av 5");
  await edit.getByRole("button",{name:"Ikke oppgitt",exact:true}).click();
  await edit.getByRole("button",{name:"Lagre hendelse",exact:true}).click();
  await expect(edit).toHaveCount(0);expect(writes[1].symptoms).toMatchObject([{severity:null,notes:historicalNotes}]);
});

test("explicit event cancellation discards a draft immediately without a confirmation",async({page})=>{
  const {writes}=await setup(page);const prompts:string[]=[];
  page.on("dialog",async dialog=>{prompts.push(dialog.type());await dialog.dismiss();});
  const trigger=page.getByRole("button",{name:"Legg til hendelse",exact:true});await trigger.click();
  const editor=page.getByRole("dialog",{name:"Legg til hendelse",exact:true});
  await editor.getByLabel("Tittel",{exact:true}).fill("Syntetisk forkastet utkast");
  await editor.getByRole("button",{name:"Avbryt",exact:true}).click();
  await expect(editor).toHaveCount(0);await expect(trigger).toBeFocused();expect(prompts).toEqual([]);expect(writes).toEqual([]);
  await trigger.click();await expect(editor.getByLabel("Tittel",{exact:true})).toHaveValue("");
});
test("retains draft on failed network response and retries the identical event request", async ({ page }) => {
  const { writes } = await setup(page); let first: unknown;
  await page.route("**/api/events", async route => {
    if (route.request().method() === "POST" && !first) { first = route.request().postDataJSON(); await route.abort(); return; }
    await route.fallback();
  });
  await page.getByRole("button", { name: "Legg til hendelse", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Legg til hendelse", exact: true });
  await editor.getByLabel("Tittel", { exact: true }).fill("Syntetisk gjenforsøk");
  await editor.getByRole("button", { name: "Lagre hendelse", exact: true }).click();
  await expect(editor.getByRole("button", { name: "Prøv samme lagring igjen", exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Prøv samme lagring igjen", exact: true }).click();
  await expect(editor).toHaveCount(0); expect(writes[0]).toEqual(first);
});

test("event revision conflict keeps the editor draft until explicit comparison", async ({ page }) => {
  const { writes, events } = await setup(page);
  await page.getByRole("button", { name: "Legg til hendelse", exact: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("Tittel", { exact: true }).fill("Syntetisk konflikt");
  await editor.getByRole("button", { name: "Lagre hendelse", exact: true }).click();
  await page.getByRole("article", { name: "Syntetisk konflikt" }).getByRole("button", { name: "Rediger hendelse" }).click();
  await editor.getByLabel("Beskrivelse", { exact: true }).fill("Mitt syntetiske utkast");
  let rejected = false;
  await page.route("**/api/events/*", async route => {
    if (!rejected && route.request().method() === "PATCH") { rejected = true; events[0] = { ...events[0], revision: 2, notes: "Annen syntetisk endring" }; await route.fulfill({ status: 409, json: { error: { code: "REVISION_CONFLICT", message: "Syntetisk konflikt" } } }); return; }
    await route.fallback();
  });
  await editor.getByRole("button", { name: "Lagre hendelse", exact: true }).click();
  await expect(editor.getByLabel("Beskrivelse", { exact: true })).toHaveValue("Mitt syntetiske utkast");
  await expect(editor.getByRole("button", { name: "Lagre hendelse", exact: true })).toBeDisabled();
  await editor.getByRole("button", { name: "Hent lagret hendelse", exact: true }).click();
  await expect(editor).toContainText("Annen syntetisk endring");
  await editor.getByRole("button", { name: "Jeg har sammenlignet – fortsett med mitt utkast", exact: true }).click();
  await editor.getByRole("button", { name: "Lagre hendelse", exact: true }).click();
  await expect(editor).toHaveCount(0); expect(writes.at(-1)).toMatchObject({ expectedRevision: 2, notes: "Mitt syntetiske utkast" });
});

test("event cards and editor stay usable across themes, mobile and enlarged text", async ({ page }) => {
  const { events } = await setup(page);
  events.push({ id:"synthetic-visual",type:"illness",title:"Syntetisk hendelse med lang tittel",startDate:"2026-01-01",endDate:null,notes:"Syntetisk beskrivelse som skal være lesbar på liten skjerm.",symptoms:[{code:"synthetic",label:"Syntetisk langt symptomnavn",severity:null,notes:"Opprinnelig styrke er uavklart."}],factors:[{code:"synthetic_factor",label:"Syntetisk faktor",value:"Lang detalj ".repeat(15)}],actions:[{id:"11111111-1111-4111-8111-111111111111",title:"Syntetisk tiltak",details:"SyntetiskTiltaksdetalj".repeat(15)}],source:{provider:"demo"},revision:1 });
  for (const width of [390,1440]) for (const theme of ["light","dark","system"]) {
    await page.setViewportSize({width,height:950});
    await page.evaluate(value=>localStorage.setItem("theme",value),theme);
    await page.emulateMedia({colorScheme:theme==="light"?"light":"dark"});await page.reload();
    const card=page.getByRole("article",{name:"Syntetisk hendelse med lang tittel"});await expect(card).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:test.info().outputPath(`events-${width}-${theme}.png`),fullPage:true});
    await card.getByRole("button",{name:"Rediger hendelse",exact:true}).click();
    const dialog=page.getByRole("dialog");await expect(dialog).toBeVisible();
    await page.evaluate(()=>{document.documentElement.style.fontSize="32px";});
    await expect(dialog.getByLabel("Tittel",{exact:true})).toHaveValue("Syntetisk hendelse med lang tittel");
    await expect.poll(async()=>{const bounds=await dialog.boundingBox();return !!bounds&&bounds.x>=-1&&bounds.x+bounds.width<=width+1;},{message:"Dialog must settle within the viewport after opening"}).toBe(true);
    await dialog.getByRole("slider",{name:"Styrke for Syntetisk langt symptomnavn",exact:true}).scrollIntoViewIfNeeded();
    await page.screenshot({path:test.info().outputPath(`event-editor-${width}-${theme}.png`)});
    await dialog.getByRole("button",{name:"Avbryt",exact:true}).click();
    await page.evaluate(()=>{document.documentElement.style.fontSize="";});
  }
});
