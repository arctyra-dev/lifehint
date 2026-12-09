import {test,expect,type Page} from "@playwright/test";
import type { EntryInput } from "../src/contracts";
async function setup(page:Page){
 const writes:EntryInput[]=[],saved:Record<string,unknown>={};
 await page.route("**/api/**",async route=>{
  const url=new URL(route.request().url()),path=url.pathname.slice(5),method=route.request().method();let data:unknown={};
  const profile={userId:"11111111-1111-4111-8111-111111111111",displayName:"Syntetisk",timeZone:"Europe/Oslo",isDemo:false,aiConsent:true,autoLog:false};
  if(path==="session")data={user:{id:profile.userId},profile,capabilities:{openai:true}};
  if(path==="places")data={places:[],stays:[]};
  if(path==="day"&&method==="GET")data={date:url.searchParams.get("date"),kind:url.searchParams.get("kind"),entry:saved[String(url.searchParams.get("kind"))]??null,metrics:[],sleep:null,activities:[],weather:null,moon:null,events:[],registrationContext:{placeId:null,placeVersionId:null,timeZone:"Europe/Oslo",timeZoneSource:"profile",source:"unknown"}};
  if (path === "day" && method === "PUT") {
   const input: EntryInput = route.request().postDataJSON();
   writes.push(input);
   const previous = saved[input.kind] as { id?: string; revision?: number } | undefined;
   const id = previous?.id ?? crypto.randomUUID();
   const timestamp = new Date().toISOString();
   data = { ...input, id, revision: (previous?.revision ?? 0) + 1, createdAt: timestamp, updatedAt: timestamp, source: { provider: "manual" } };
   saved[input.kind] = data;
  }
  await route.fulfill({json:{data},headers:{"Cache-Control":"no-store"}});
 });
 await page.goto("/history/2026-10-20");return writes;
}
test("a journal factor and its note stay in the same period",async({page})=>{
 const writes=await setup(page),night=page.locator("#night"),day=page.locator("#day");
 await expect(night.getByRole("button",{name:/Velg sted · endre sted for natten/})).toBeVisible();
 await expect(night.getByRole("heading",{name:"Sted",exact:true})).toHaveCount(0);
 await night.getByLabel("Kort notat",{exact:true}).fill("Syntetisk engangshendelse");
 await night.getByRole("button",{name:"Faktor",exact:true}).click();
 const picker = page.getByRole("dialog", { name: "Mulige påvirkningsfaktorer" });
 await picker.getByLabel("Søk etter faktor").fill("Syntetisk faktor");
 await picker.getByRole("button", { name: "Legg til «Syntetisk faktor»" }).click();
 await picker.getByRole("button", { name: "Lagre faktorer" }).click();
 await expect(night.getByLabel("Kort notat",{exact:true})).toHaveValue("Syntetisk engangshendelse");
 await expect(night.getByRole("button",{name:"Syntetisk faktor",exact:true})).toBeVisible();
 await expect(night.getByRole("status")).toContainText("Lagret");
 expect(writes.at(-1)).toMatchObject({kind:"night",note:"Syntetisk engangshendelse",factors:[{label:"Syntetisk faktor",value:true}]});
 await expect(day.getByLabel("Kort notat",{exact:true})).toHaveValue("");
});
