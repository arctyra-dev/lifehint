import {test,expect} from "@playwright/test";

test.use({launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:["--blink-settings=defaultFontSize=20"]}});

test("dialog stays within pixel breakpoints with larger browser default text",async({page})=>{
  const profile={userId:"11111111-1111-4111-8111-111111111111",displayName:"Syntetisk",timeZone:"Europe/Oslo",isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};
  await page.route("**/api/**",async route=>{
    const path=new URL(route.request().url()).pathname.slice(5);
    const data=path==="session"?{user:{id:profile.userId},profile,capabilities:{}}:path==="profile"?{profile,conditions:[],regimens:[],labResults:[],goals:[],preferences:[],archive:[]}:path==="events"?{events:[]}:{};
    await route.fulfill({json:{data}});
  });
  await page.setViewportSize({width:700,height:1000});await page.goto("/health");
  expect(await page.evaluate(()=>matchMedia("(min-width: 40rem)").matches)).toBe(false);
  await page.getByRole("button",{name:"Legg til tilstand",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Legg til tilstand",exact:true});
  await expect(dialog).toBeVisible();
  await expect.poll(async()=>{const box=await dialog.boundingBox();return !!box&&box.x>=0&&box.x+box.width<=701;}).toBe(true);
  await expect(dialog.locator('[data-slot="dialog-drawer-handle"]')).toBeHidden();
  await page.setViewportSize({width:390,height:844});
  await expect.poll(async()=>{const box=await dialog.boundingBox();return !!box&&Math.abs(box.x)<=1&&Math.abs(box.width-390)<=1&&Math.abs(box.y+box.height-844)<=1;}).toBe(true);
  await expect(dialog.locator('[data-slot="dialog-drawer-handle"]')).toBeVisible();
});
