import {test,expect} from "@playwright/test";
test("preference updates keep card identity and surrounding positions stable",async({page})=>{
  const profile={userId:"11111111-1111-4111-8111-111111111111",displayName:"Syntetisk",timeZone:"Europe/Oslo",isDemo:false,mfaEnabled:false,aiConsent:false,autoLog:false};
  const records=["A","B","C"].map(id=>({id,kind:"preference",subtype:"food",name:`Syntetisk ${id}`,notes:"Syntetisk beskrivelse",revision:1,source:{provider:"manual"},details:{preferenceStance:null,preferencePriority:null} as Record<string,unknown>}));
  let release=()=>{};let held=false;const pending=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/**",async route=>{
    const path=new URL(route.request().url()).pathname.slice(5);let data:unknown={};
    if(path==="session")data={user:{id:profile.userId},profile,capabilities:{}};
    if(path==="profile")data={profile,conditions:[],regimens:[],labResults:[],goals:[],preferences:records,archive:[]};
    if(path==="events")data={events:[]};
    if(path.startsWith("health-records/")&&route.request().method()==="PATCH"){
      const input=route.request().postDataJSON(),record=records.find(item=>item.id===path.split("/")[1])!;held=true;await pending;
      for(const key of ["preferenceStance","preferencePriority"])if(input[key]!==undefined)record.details[key]=input[key];record.revision++;data=record;
    }
    await route.fulfill({json:{data}});
  });
  await page.setViewportSize({width:1440,height:1000});await page.goto("/health?section=food");
  const card=page.getByRole("article",{name:"Syntetisk B",exact:true}),next=page.getByRole("article",{name:"Syntetisk C",exact:true});
  await card.scrollIntoViewIfNeeded();await card.evaluate(node=>node.setAttribute("data-synthetic-identity","retained"));
  const initial=await next.evaluate(node=>node.getBoundingClientRect().top+scrollY);
  try{
    await card.getByRole("radio",{name:"Unngår",exact:true}).click();await expect.poll(()=>held).toBe(true);
    expect(await next.evaluate(node=>node.getBoundingClientRect().top+scrollY)).toBeCloseTo(initial,0);
    release();await expect(card.getByRole("radio",{name:"Unngår",exact:true})).toHaveAttribute("data-state","on");
    await expect(card.getByRole("radio",{name:"Høy",exact:true})).toBeEnabled();
    await expect(card).toHaveAttribute("data-synthetic-identity","retained");
    await expect(card.getByRole("status")).toHaveCount(0);
    await expect(card.getByText("Lagret",{exact:true})).toHaveCount(0);
    await expect(page.getByText("Preferansevalget er lagret.",{exact:true})).toBeVisible();
    expect(await next.evaluate(node=>node.getBoundingClientRect().top+scrollY)).toBeCloseTo(initial,0);
  }finally{release();}
});
