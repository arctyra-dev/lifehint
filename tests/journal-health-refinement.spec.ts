import {test,expect,type Page} from "@playwright/test";
import type { CaptureView, EntryInput } from "../src/contracts";
async function setup(page:Page){
 const writes:Record<string,unknown>[]=[],saved:Record<string,unknown>={};let capture:CaptureView|null=null;
 await page.route("**/api/**",async route=>{
  const url=new URL(route.request().url()),path=url.pathname.slice(5),method=route.request().method();let data:unknown={};
  const profile={userId:"11111111-1111-4111-8111-111111111111",displayName:"Syntetisk",timeZone:"Europe/Oslo",isDemo:false,aiConsent:true,autoLog:false};
  if(path==="session")data={user:{id:profile.userId},profile,capabilities:{openai:true}};
  if(path==="places")data={places:[],stays:[]};
  if(path==="day"&&method==="GET")data={date:url.searchParams.get("date"),kind:url.searchParams.get("kind"),entry:saved[String(url.searchParams.get("kind"))]??null,metrics:[],sleep:null,activities:[],weather:null,moon:null,events:[],registrationContext:{placeId:null,placeVersionId:null,timeZone:"Europe/Oslo",timeZoneSource:"profile",source:"unknown"}};
  if (path === "day" && method === "PUT") {
   const input: EntryInput = route.request().postDataJSON();
   writes.push({ ...input, endpoint: path });
   const previous = saved[input.kind] as { id?: string; revision?: number } | undefined;
   const id = previous?.id ?? crypto.randomUUID();
   const timestamp = new Date().toISOString();
   data = { ...input, id, revision: (previous?.revision ?? 0) + 1, createdAt: timestamp, updatedAt: timestamp, source: { provider: "manual" } };
   saved[input.kind] = data;
   const receipt = input.captureRefs?.find(ref => ref.captureId === capture?.id);
   if (capture && receipt) {
    const items = capture.items.map(item => receipt.itemIds.includes(item.id) ? { ...item, status: "saved" as const, recordId: id } : item);
    capture = { ...capture, items, status: items.some(item => item.status === "draft") ? "needs_clarification" : "saved", updatedAt: timestamp };
   }
  }
  if(path==="captures"&&method==="POST"){const input=route.request().postDataJSON();writes.push({...input,endpoint:path});const timestamp=new Date().toISOString();capture={id:"22222222-2222-4222-8222-222222222222",date:input.date,kind:input.kind,transcript:input.text,status:"needs_clarification",error:null,createdAt:timestamp,updatedAt:timestamp,items:[{id:"33333333-3333-4333-8333-333333333333",type:"factor",date:input.date,kind:input.kind,label:"Toalettbesøk",value:{code:"night_toilet",unit:"ganger",label:"Toalettbesøk",value:2},status:"draft",clarification:null}]};data=capture;}
  if(path.startsWith("captures/")&&method==="GET")data=capture;
  if(path.endsWith("/resolve")&&method==="POST")data=capture;
  await route.fulfill({json:{data},headers:{"Cache-Control":"no-store"}});
 });
 await page.goto("/history/2026-10-20");return writes;
}
test("header place badge and AI suggestions share one draft without overwriting short notes",async({page})=>{
 const writes=await setup(page),night=page.locator("#night"),day=page.locator("#day");
 await expect(night.getByRole("button",{name:/Velg sted · endre sted for natten/})).toBeVisible();
 await expect(night.getByRole("heading",{name:"Sted",exact:true})).toHaveCount(0);
 await night.getByLabel("Kort notat",{exact:true}).fill("Syntetisk engangshendelse");
 await day.getByLabel("Kort notat",{exact:true}).fill("Ulagret dag");
 await night.getByLabel("Beskriv natten",{exact:true}).fill("Våknet for et toalettbesøk.");
 await night.getByRole("button",{name:"Fyll ut med KI",exact:true}).click();
 await night.getByRole("button",{name:"Bruk i registreringen",exact:true}).click();
 await expect(night.getByLabel("Kort notat",{exact:true})).toHaveValue("Syntetisk engangshendelse");
 await expect(night.getByRole("button",{name:"Toalettbesøk · 2",exact:true})).toBeVisible();
 await expect(night.getByRole("status")).toContainText("Lagret");
 expect(writes.find(write=>write.endpoint==="captures")).toMatchObject({mode:"draft",kind:"night"});
 expect(writes.find(write=>write.endpoint==="day"&&(write.captureRefs as unknown[])?.length)).toMatchObject({note:"Syntetisk engangshendelse",captureRefs:[{captureId:"22222222-2222-4222-8222-222222222222",itemIds:["33333333-3333-4333-8333-333333333333"]}]});
 await expect(day.getByLabel("Kort notat",{exact:true})).toHaveValue("Ulagret dag");
});
