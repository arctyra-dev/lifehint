import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { assertTestDatabase } from "../scripts/local";

// Independent synthetic fixtures; real local Auth/API/DB, no provider calls.
test.use({serviceWorkers:"block",trace:"off"});
test.setTimeout(90_000);
const target=JSON.parse(readFileSync('.local/test-env.json','utf8')) as {databaseUrl:string;apiUrl:string;serviceKey:string};
assertTestDatabase(target.databaseUrl);
if(new URL(target.apiUrl).port!=='55331')throw new Error('Refusing unexpected test Auth');
const db=postgres(target.databaseUrl,{max:1,prepare:false});
const admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const email=`workout-${crypto.randomUUID()}@synthetic.test`;
let owner:string;
const exerciseIds=new Set<string>();
test.beforeAll(async()=>{
  const created=await admin.auth.admin.createUser({email,email_confirm:true});if(created.error||!created.data.user)throw new Error('Synthetic owner setup failed');owner=created.data.user.id;
  await db`insert into public.profiles(user_id,is_demo,display_name) values(${owner},true,'Syntetisk treningsbruker')`;
  for(const suffix of ['a','b'])await db`insert into public.activities(user_id,name,type,start_at,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},${'Syntetisk Garmin '+suffix},'strength_training','2026-01-03T12:00:00Z',1200,'{"provider":"garmin"}','garmin',${'synthetic-workout-'+suffix},'Europe/Oslo')`;
});
test.afterAll(async()=>{if(owner)await admin.auth.admin.deleteUser(owner);for(const id of exerciseIds)await db`delete from public.exercises where id=${id}`;await db.end();});
async function login(page:Page){
  const link=await admin.auth.admin.generateLink({type:'magiclink',email});if(link.error||!link.data.properties.email_otp)throw new Error('Synthetic OTP setup failed');
  const result=await page.request.post('/api/auth/verify',{data:{email,token:link.data.properties.email_otp},headers:{Origin:'http://localhost:3018'}});expect(result.status()).toBe(200);
}

for(const mobile of [false,true])test(`real synthetic training flow ${mobile?'mobile dark':'desktop light'}`,async({page}, testInfo)=>{
  await page.setViewportSize(mobile?{width:390,height:844}:{width:1365,height:980});
  await page.emulateMedia({colorScheme:mobile?'dark':'light'});
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('Service Worker registration blocked'))errors.push(`${message.text()} (${message.location().url})`);});
  await login(page);await page.goto('/health');
  await page.getByRole('link',{name:'Trening',exact:true}).filter({visible:true}).first().click();
  await expect(page.getByRole('heading',{name:'Trening',exact:true})).toBeVisible();
  for(const exerciseName of ['Syntetisk øvelse én','Syntetisk øvelse to']){const response=await page.request.post('/api/exercises',{data:{name:exerciseName,share:true,requestId:crypto.randomUUID()},headers:{Origin:'http://localhost:3018'}});expect(response.status()).toBe(201);exerciseIds.add((await response.json()).data.id);}
  await page.getByRole('button',{name:'Ny treningsøkt',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Ny treningsøkt',exact:true});
  await editor.getByLabel('Navn på treningsøkten').fill(mobile?'Syntetisk mobiløkt':'Syntetisk desktopøkt');
  await editor.getByRole('button',{name:'Legg til øvelse',exact:true}).click();
  const exercisePicker=page.getByRole('dialog',{name:'Velg øvelse',exact:true});
  await exercisePicker.getByRole('searchbox',{name:'Søk etter øvelse',exact:true}).fill('Syntetisk øvelse én');
  await exercisePicker.getByRole('button',{name:'Velg Syntetisk øvelse én',exact:true}).click();
  await editor.getByLabel('Beskrivelse for øvelse 1').fill('Valgfri tekst, uten strukturerte doser');
  await editor.getByRole('button',{name:'Legg til øvelse',exact:true}).click();
  await exercisePicker.getByRole('searchbox',{name:'Søk etter øvelse',exact:true}).fill('Syntetisk øvelse to');
  await exercisePicker.getByRole('button',{name:'Velg Syntetisk øvelse to',exact:true}).click();
  await editor.getByRole('button',{name:'Lagre treningsøkt',exact:true}).click();
  await expect(editor).toHaveCount(0);
  const name=mobile?'Syntetisk mobiløkt':'Syntetisk desktopøkt';
  const card=page.getByRole('article',{name,exact:true});await expect(card).toContainText('0 gjennomføringer');
  await page.goto('/history/2026-01-03');
  const activity=page.getByRole('article',{name:'Syntetisk Garmin a',exact:true});
  await activity.getByRole('button',{name:/Koble til treningsøkt|Bytt treningsøkt/}).click();
  const picker=page.getByRole('dialog',{name:'Velg treningsøkt',exact:true});
  await picker.getByRole('combobox',{name:'Treningsøkt'}).click();
  await page.getByRole('option',{name,exact:true}).click();
  await expect(picker).toContainText('Syntetisk øvelse én');
  await picker.getByRole('button',{name:'Bekreft kobling',exact:true}).click();
  await expect(picker).toHaveCount(0);await expect(activity).toContainText(name);
  await page.reload();await expect(activity).toContainText(name);
  await page.goto('/health/training');await expect(card).toContainText('1 gjennomføring');
  await card.getByRole('link',{name,exact:true}).click();
  const detail=page.locator('main#main');await expect(detail.getByRole('heading',{name,exact:true})).toBeVisible();await expect(detail).toContainText('Syntetisk øvelse to');
  await expect(detail.getByRole('textbox')).toHaveCount(0);await expect(detail).toContainText('Syntetisk Garmin a');
  await page.screenshot({path:testInfo.outputPath(`training-${mobile?'mobile-dark':'desktop-light'}.png`),fullPage:false,animations:'disabled'});
  await detail.getByRole('button',{name:'Arkiver økt',exact:true}).click();await expect(detail).toContainText('Arkivert økt');
  await page.goto('/training');await expect(card).toHaveCount(0);
  await page.getByRole('button',{name:'Arkiverte',exact:true}).click();await expect(card).toContainText('1 gjennomføring');
  await card.getByRole('link',{name,exact:true}).click();await detail.getByRole('button',{name:'Åpne økt igjen',exact:true}).click();await expect(detail.getByRole('button',{name:'Arkiver økt',exact:true})).toBeVisible();
  await page.goto('/history/2026-01-03');await expect(activity).toContainText(name);
  await activity.getByRole('button',{name:'Fjern kobling',exact:true}).click();
  await expect(activity).not.toContainText(name);
  await page.goto('/health/training');await expect(card).toContainText('0 gjennomføringer');
  await page.emulateMedia({colorScheme:mobile?'light':'dark'});
  await expect(page.locator('html')).toHaveClass(mobile?/light/:/dark/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('anonymous training API is private and never cached',async({request})=>{
  const response=await request.get('/api/workout-templates');expect(response.status()).toBe(401);expect(response.headers()['cache-control']).toContain('no-store');
});

for(const mobile of [false,true])test(`many synthetic workouts and a long name remain accessible on ${mobile?'mobile':'desktop'}`,async({page})=>{
  await page.setViewportSize(mobile?{width:390,height:844}:{width:1365,height:980});
  await login(page);
  const token=crypto.randomUUID().slice(0,8);
  const names=Array.from({length:12},(_,index)=>index===0?`Syntetisk ${token} ${'langt treningsnavn '.repeat(5).trim()}`:`Syntetisk ${token} økt ${index}`);
  for(const name of names){
    const response=await page.request.post('/api/workout-templates',{data:{name,exercises:[{name:'Syntetisk øvelse'}],requestId:crypto.randomUUID()},headers:{Origin:'http://localhost:3018'}});
    expect(response.status()).toBe(201);
  }
  await page.goto('/training');
  for(const name of names)await expect(page.getByRole('article',{name,exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  const link=page.getByRole('article',{name:names[0],exact:true}).getByRole('link',{name:names[0],exact:true});
  await link.focus();await expect(link).toBeFocused();await page.keyboard.press('Enter');
  await expect(page.getByRole('heading',{name:names[0],exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('opening and cancelling drafts never saves, and Escape protects the unsaved list',async({page})=>{
  await login(page);await page.goto('/health/training');
  const before=await page.request.get('/api/workout-templates');const count=(await before.json()).data.templates.length;
  await page.getByRole('button',{name:'Ny treningsøkt',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Ny treningsøkt',exact:true});
  await editor.getByLabel('Navn på treningsøkten').fill('Ulagret syntetisk utkast');
  let confirmations=0;page.on('dialog',async dialog=>{confirmations++;await dialog.dismiss();});
  await page.keyboard.press('Escape');await expect(editor).toBeVisible();expect(confirmations).toBe(1);
  await editor.getByRole('button',{name:'Avbryt',exact:true}).click();await expect(editor).toHaveCount(0);expect(confirmations).toBe(1);
  const after=await page.request.get('/api/workout-templates');expect((await after.json()).data.templates.length).toBe(count);
});
