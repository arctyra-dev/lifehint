import { test, expect, type Page } from "@playwright/test";
import type { EventMetricsView } from "../src/domain/event-metrics";

// Independent synthetic event/measurements. No private source values.
const fixture: EventMetricsView = { eventId:"33333333-3333-4333-8333-333333333333",provider:"garmin",timeZone:"Europe/Oslo",eventInterval:{from:"2026-01-01",to:"2026-01-03"},displayedInterval:{from:"2026-01-01",to:"2026-01-03"},endUnknown:false,previousFrom:null,nextFrom:null,series:[
  {code:"stress",label:"Stress",unit:"score",observedDays:2,points:[{date:"2026-01-01",value:0},{date:"2026-01-02",value:null},{date:"2026-01-03",value:42}]},
  {code:"hrv_overnight",label:"HRV gjennom natten",unit:"ms",observedDays:1,points:[{date:"2026-01-01",value:36},{date:"2026-01-02",value:null},{date:"2026-01-03",value:null}]},
  {code:"sleep_duration",label:"Søvnlengde",unit:"s",observedDays:1,points:[{date:"2026-01-01",value:27000},{date:"2026-01-02",value:null},{date:"2026-01-03",value:null}]},
] };
async function setup(page:Page, metrics:EventMetricsView = fixture) {
  const requests:string[]=[];
  await page.route("**/api/**",async route=>{
    const path=new URL(route.request().url()).pathname.slice(5);
    let data:unknown={};
    const profile={userId:"11111111-1111-4111-8111-111111111111",timeZone:"Europe/Oslo",displayName:"Syntetisk bruker",isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};
    if(path==="session")data={user:{id:profile.userId},profile,capabilities:{}};
    if(path==="profile")data={profile,conditions:[],regimens:[],labResults:[],goals:[],preferences:[],archive:[]};
    if(path==="events")data={events:[{id:fixture.eventId,type:"other",title:"Syntetisk måleperiode",startDate:"2026-01-01",endDate:metrics.endUnknown?null:"2026-01-03",notes:"",source:{provider:"demo"},revision:1}],symptomDefinitions:[]};
    if(path.endsWith("/metrics")){requests.push(route.request().url());data=metrics;}
    await route.fulfill({json:{data}});
  });
  await page.goto("/health?section=events");
  const card=page.getByRole("article",{name:"Syntetisk måleperiode",exact:true});
  await card.scrollIntoViewIfNeeded();
  return {card,requests};
}
test("automatically loads measured series, null gaps, zero and accessible per-series values",async({page})=>{
  const {card,requests}=await setup(page);
  await expect(card.getByRole("region",{name:"Stress",exact:true})).toBeVisible();
  expect(requests).toHaveLength(1);
  await card.getByText("Vis verdier for Stress",{exact:true}).click();
  const values=card.getByRole("region",{name:"Verdier for Stress",exact:true});
  await expect(values).toContainText("0 poeng");await expect(values).toContainText("Mangler");await expect(values.getByRole("row")).toHaveCount(4);
  await card.getByText("Vis verdier for Søvnlengde",{exact:true}).click();await expect(card.getByRole("region",{name:"Verdier for Søvnlengde"})).toContainText("7 t 30 min");
  await card.getByText("Målinger i perioden",{exact:true}).click();await expect(values).not.toBeVisible();
});
test("shows bounded unknown-end window and explicit previous/next paging",async({page})=>{
  const {card,requests}=await setup(page,{...fixture,endUnknown:true,eventInterval:{from:"2026-01-01",to:null},nextFrom:"2026-01-04"});
  await expect(card).toContainText("Sluttdato er ikke oppgitt");await expect(card).toContainText("begge datoer inkludert");
  await expect(card.getByRole("button",{name:"Forrige periode"})).toBeDisabled();
  await card.getByRole("button",{name:"Neste periode"}).click();await expect.poll(()=>requests.some(url=>url.endsWith("?from=2026-01-04"))).toBe(true);
});
test("shows genuine empty states and retry after failed measurement fetch",async({page})=>{
  let fail=true;
  const {card}=await setup(page,{...fixture,series:[]});
  await page.route("**/api/events/*/metrics",async route=>{if(fail){fail=false;await route.fulfill({status:503,json:{error:{message:"Synthetic service error",code:"synthetic"}}});return;}await route.fallback();});
  await page.reload();await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("button",{name:"Prøv målingene igjen"})).toBeVisible();
  await card.getByRole("button",{name:"Prøv målingene igjen"}).click();
  await expect(card).toContainText("Ingen Garmin-målinger i dette tidsrommet.");
});
test("measurement charts fit desktop/mobile, all themes and enlarged text",async({page})=>{
  const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
  const {card}=await setup(page);
  for(const width of [390,1440])for(const theme of ["light","dark","system"]){
    await page.setViewportSize({width,height:1000});await page.evaluate(value=>localStorage.setItem("theme",value),theme);await page.emulateMedia({colorScheme:theme==="light"?"light":"dark"});await page.reload();await card.scrollIntoViewIfNeeded();
    await expect(card.getByRole("region",{name:"Stress",exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await card.getByText("Vis verdier for Stress",{exact:true}).click();
    await page.evaluate(()=>{document.documentElement.style.fontSize="32px";});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:test.info().outputPath(`metrics-${width}-${theme}.png`),fullPage:true});
    await page.evaluate(()=>{document.documentElement.style.fontSize="";});
  }
  expect(errors).toEqual([]);
});


test("refreshes existing database measurements on focus and minute interval only while expanded",async({page})=>{
  await page.clock.install();
  const {card,requests}=await setup(page);
  await expect(card.getByRole("region",{name:"Stress",exact:true})).toBeVisible();

  const initial=requests.length;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect.poll(()=>requests.length).toBeGreaterThan(initial);
  const focused=requests.length;
  await page.clock.runFor(60_001);
  await expect.poll(()=>requests.length).toBeGreaterThan(focused);
  await card.getByText("Målinger i perioden",{exact:true}).click();
  const collapsed=requests.length;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await page.clock.runFor(60_001);
  expect(requests.length).toBe(collapsed);
});


test("retains chart height and table when scrolled away and back without another initial read",async({page})=>{
  const {card,requests}=await setup(page);
  const stress=card.getByRole("region",{name:"Stress",exact:true});
  await expect(stress).toBeVisible();
  await card.getByText("Vis verdier for Stress",{exact:true}).click();
  const values=card.getByRole("region",{name:"Verdier for Stress",exact:true});
  await expect(values).toContainText("0 poeng");
  const height=await card.evaluate(node=>node.getBoundingClientRect().height);
  const before=requests.length;
  await page.evaluate(()=>{document.querySelector("main")!.style.paddingBottom="2400px";window.scrollTo(0,document.documentElement.scrollHeight);});
  await expect.poll(()=>card.evaluate(node=>node.getBoundingClientRect().bottom<0)).toBe(true);
  await expect(stress).toHaveCount(1);
  expect(await card.evaluate(node=>node.getBoundingClientRect().height)).toBeCloseTo(height,0);
  await stress.scrollIntoViewIfNeeded();
  await expect(values).toContainText("0 poeng");
  expect(requests.length).toBe(before);
});


test("retains successful charts and expanded values through a failed background refresh, then recovers",async({page})=>{
  const {card}=await setup(page);
  await expect(card.getByRole("region",{name:"Stress",exact:true})).toBeVisible();
  await card.getByText("Vis verdier for Stress",{exact:true}).click();
  const values=card.getByRole("region",{name:"Verdier for Stress",exact:true});
  await expect(values).toContainText("0 poeng");
  let failing=true;
  await page.route("**/api/events/*/metrics",async route=>{
    if(failing){await route.fulfill({status:503,json:{error:{code:"synthetic_refresh",message:"Synthetic refresh failure"}}});return;}
    await route.fulfill({json:{data:{...fixture,series:fixture.series.map(series=>series.code==="stress"?{...series,points:series.points.map(point=>point.value===42?{...point,value:43}:point)}:series)}}});
  });
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(card.getByRole("alert")).toBeVisible();
  await expect(values).toBeVisible();
  await expect(values).toContainText("0 poeng");
  await expect(card).toContainText("Viser sist hentede målinger");
  failing=false;
  await card.getByRole("button",{name:"Prøv målingene igjen"}).click();
  await expect(values).toContainText("43 poeng");
  await expect(values).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
});
