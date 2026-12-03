import {test,expect,type Page} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {assertTestDatabase} from '../scripts/local';
test.use({serviceWorkers:'block',trace:'off'});
const target=JSON.parse(readFileSync('.local/test-env.json','utf8'));
assertTestDatabase(target.databaseUrl);const apiUrl=new URL(target.apiUrl);if(apiUrl.hostname!=='127.0.0.1'||apiUrl.port!=='55331')throw Error('Wrong test API');
const db=postgres(target.databaseUrl,{max:1,prepare:false}),admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}),owners:string[]=[];
test.afterAll(async()=>{for(const owner of owners)await admin.auth.admin.deleteUser(owner);await db.end();});
async function choose(page:Page,value:string){await page.locator('#night').getByRole('button',{name:/endre soveforhold for natten/}).click();await page.getByRole('dialog',{name:'Hvordan sov du?',exact:true}).getByRole('combobox',{name:'Soveforhold',exact:true}).click();await page.getByRole('option',{name:value,exact:true}).click();}
test('real synthetic profile preference suggests new nights, preserves saved clear and history, and never writes on open',async({page})=>{
 await page.clock.install({time:new Date('2026-10-27T10:00:00Z')});
 const email=`night-default-${crypto.randomUUID()}@synthetic.test`,created=await admin.auth.admin.createUser({email,email_confirm:true});if(created.error||!created.data.user)throw Error('Synthetic owner failed');const id=created.data.user.id;owners.push(id);
 await db`insert into public.profiles(user_id,is_demo,display_name,time_zone,default_sleeping_arrangement) values(${id},true,'Syntetisk nattstandard','Europe/Oslo','shared_bed')`;
 const link=await admin.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw Error('Synthetic login failed');
 const headers={Origin:'http://localhost:3018'};expect((await page.request.post('/api/auth/verify',{headers,data:{email,token:link.data.properties.email_otp}})).status()).toBe(200);
 let writes=0;page.on('request',request=>{if(request.method()==='PUT'&&new URL(request.url()).pathname==='/api/day')writes++;});
 const badge=()=>page.locator('#night').getByRole('button',{name:/endre soveforhold for natten/});
 await page.goto('/history/2026-10-27');await expect(badge()).toHaveText('Delt seng');await expect(page.getByText('Notat eller detaljer er ikke lagret ennå.',{exact:false})).toHaveCount(0);expect(writes).toBe(0);expect(await db`select id from public.daily_entries where user_id=${id}`).toHaveLength(0);
 await choose(page,'Ikke oppgitt');await expect.poll(async()=>(await db`select sleeping_arrangement from public.daily_entries where user_id=${id} and kind='night' and date='2026-10-27'`)[0]).toEqual({sleeping_arrangement:null});
 await page.reload();await expect(badge()).toHaveText('Ikke oppgitt');
 await page.locator('#night').getByRole('radio',{name:'4 av 5',exact:true}).click();await expect.poll(async()=>(await db`select quality,sleeping_arrangement from public.daily_entries where user_id=${id} and kind='night' and date='2026-10-27'`)[0]).toEqual({quality:4,sleeping_arrangement:null});
 await page.goto('/history/2026-10-26');await expect(badge()).toHaveText('Ikke oppgitt');expect(await db`select id from public.daily_entries where user_id=${id} and date='2026-10-26'`).toHaveLength(0);
  await page.goto('/history/2026-10-27');await expect(badge()).toHaveText('Ikke oppgitt');await expect(page.locator('#day').getByRole('button',{name:/endre soveforhold/})).toHaveCount(0);
  await choose(page,'Alene');await expect.poll(async()=>(await db`select sleeping_arrangement from public.daily_entries where user_id=${id} and kind='night' and date='2026-10-27'`)[0]?.sleeping_arrangement).toBe('alone');
 expect((await page.request.patch('/api/profile',{headers,data:{defaultSleepingArrangement:'shared_room'}})).status()).toBe(200);
  await page.reload();await expect(badge()).toHaveText('Alene');
  // Only this disposable synthetic owner in the guarded test DB is reset to a
  // fresh current night; the app deliberately disallows future observations.
  await db`delete from public.daily_entries where user_id=${id}`;const beforeReload=writes;await page.reload();await expect(badge()).toHaveText('Delt rom');
  expect(await db`select id from public.daily_entries where user_id=${id}`).toHaveLength(0);expect(writes).toBe(beforeReload);
});
