import {test,expect} from "@playwright/test";

test("a historical stay can suggest a place without changing the stay or showing time controls",async({page})=>{
  const placeId="22222222-2222-4222-8222-222222222222",versionId="33333333-3333-4333-8333-333333333333";
  const profile={userId:"11111111-1111-4111-8111-111111111111",displayName:"Syntetisk stedstest",timeZone:"Europe/Oslo",isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};
  const writes:string[]=[];
  await page.route("**/api/**",async route=>{
    if(route.request().method()!=="GET")writes.push(route.request().url());
    const url=new URL(route.request().url()),endpoint=url.pathname.slice(5),kind=url.searchParams.get("kind")??"day";
    const context={placeId:kind==="day"?placeId:null,placeVersionId:kind==="day"?versionId:null,timeZone:kind==="day"?"America/New_York":"Europe/Oslo",timeZoneSource:"place",source:kind==="day"?"stay":"unknown"};
    const data=endpoint==="session"?{user:{id:profile.userId,email:"synthetic-stay@example.test"},profile,capabilities:{openai:false,garmin:false,frost:false},budget:null}:endpoint==="places"?{places:[{id:placeId,name:"Syntetisk historisk sted",latitude:null,longitude:null,timeZone:"Europe/Oslo",favorite:false,archived:false,version:2}],stays:[]}:endpoint==="day"?{date:"2026-08-04",kind,entry:null,metrics:[],sleep:null,activities:[],weather:null,moon:null,events:[],registrationContext:context,stays:kind==="day"?[{id:"44444444-4444-4444-8444-444444444444",placeId,placeVersionId:versionId,placeName:"Syntetisk historisk sted",timeZone:"America/New_York",startAt:"2026-08-04T12:00:00Z",endAt:"2026-08-04T22:00:00Z",kind:"day",confirmed:true}]:[]}:{};
    await route.fulfill({json:{data},headers:{"Cache-Control":"no-store"}});
  });
  await page.goto("/history/2026-08-04");
  await page.locator("#day").getByRole("button",{name:/Syntetisk historisk sted · endre sted for dagen$/}).click();
  const dialog=page.getByRole("dialog",{name:"Hvor var du?",exact:true});
  await expect(dialog.getByRole("combobox",{name:"Velg sted",exact:true})).toContainText("Syntetisk historisk sted");
  await expect(dialog.getByText(/^Tidssone:/)).toHaveCount(0);
  await expect(dialog.getByRole("button",{name:"Registrer opphold",exact:true})).toHaveCount(0);
  await page.keyboard.press("Escape");await expect(dialog).toHaveCount(0);expect(writes).toEqual([]);
});
