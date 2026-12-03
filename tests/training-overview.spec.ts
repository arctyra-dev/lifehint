import {test,expect,type Page} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {assertTestDatabase} from '../scripts/local';
test.use({serviceWorkers:'block',trace:'off',actionTimeout:15000});test.setTimeout(90000);
const target=JSON.parse(readFileSync('.local/test-env.json','utf8')) as {databaseUrl:string;apiUrl:string;serviceKey:string};
assertTestDatabase(target.databaseUrl);if(new URL(target.apiUrl).port!=='55331')throw Error('Unexpected synthetic Auth target');
const db=postgres(target.databaseUrl,{max:1,prepare:false}),admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const token=crypto.randomUUID().slice(0,8),email=`overview-${token}@synthetic.test`,headers={Origin:'http://localhost:3018'};let owner:string;
test.beforeAll(async()=>{const result=await admin.auth.admin.createUser({email,email_confirm:true});if(result.error||!result.data.user)throw Error('Synthetic setup failed');owner=result.data.user.id;await db`insert into public.profiles(user_id,is_demo,display_name) values(${owner},true,'Syntetisk kortoversikt')`;});
test.afterAll(async()=>{if(owner)await admin.auth.admin.deleteUser(owner);await db.end();});
async function login(page:Page){const link=await admin.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw Error('Synthetic login failed');expect((await page.request.post('/api/auth/verify',{data:{email,token:link.data.properties.email_otp},headers})).status()).toBe(200);}

for(const mobile of [false,true])test(`compact linked cards and independent collapsible headers ${mobile?'mobile dark':'desktop light'}`,async({page})=>{
 await page.setViewportSize(mobile?{width:390,height:844}:{width:1365,height:980});await page.emulateMedia({colorScheme:mobile?'dark':'light'});await login(page);
 const errors:string[]=[];page.on('pageerror',failure=>errors.push(failure.message));
 const suffix=`${token}-${mobile?'m':'d'}`,programName=`Syntetisk oversiktsoppsett ${suffix}`,name=`Syntetisk oversiktsøkt ${suffix}`;
 const post=async(path:string,data:object)=>(await(await page.request.post(`/api/${path}`,{data:{...data,requestId:crypto.randomUUID()},headers})).json()).data;
 const program=await post('workout-programs',{name:programName});
 const template=await post('workout-templates',{name,programId:program.id,exercises:[{name:'Syntetisk knebøy',sets:3,repetitions:8,weightKg:0},{name:'Syntetisk kildeøvelse',description:'Sett: 2\nRepetisjoner fra: 7\nMerknad: Ikke i kortet'},{name:'Syntetisk roing',weightKg:12.5,durationSeconds:90},{name:'Syntetisk press'},{name:'Syntetisk utfall'},{name:'Syntetisk sjetteøvelse'}]});
 let detailReads=0;page.on('request',request=>{if(new URL(request.url()).pathname===`/api/workout-templates/${template.id}`&&request.method()==='GET')detailReads++;});
 await page.goto('/training');
 const main=page.locator('main#main'),group=main.getByRole('region',{name:`Oppsett ${programName}`,exact:true}),card=group.getByRole('article',{name,exact:true});
 await expect(card).toBeVisible();await expect(card).toContainText('3 sett · 8 rep · 0 kg');await expect(card).toContainText('Kilde: Sett: 2');await expect(card).toContainText('12,5 kg · 1 min 30 sek');await expect(card).toContainText('2 flere øvelser');await expect(card).not.toContainText('Ikke i kortet');
 await expect(card.getByRole('combobox')).toHaveCount(0);await expect(card.getByRole('link')).toHaveCount(1);expect(detailReads).toBe(0);
 const title=card.getByRole('heading',{name,exact:true}),badge=card.getByText('Versjon 1',{exact:true});
 const a=(await title.boundingBox())!,b=(await badge.boundingBox())!;
 expect(b.x).toBeGreaterThanOrEqual(a.x+a.width);
 await expect(card.getByRole('button')).toHaveCount(0);await expect(group.getByRole('button',{name:'Arkiver oppsett',exact:true})).toHaveText('');
 const history=group.getByRole('region',{name:'Oppsettets versjonshistorikk',exact:true});
 expect(await history.evaluate((node)=>{const card=node.parentElement!.querySelector('[role="article"]')!;return Boolean(card.compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING);})).toBe(true);
 const trigger=()=>group.getByRole('button',{name:new RegExp(`^(Skjul|Vis) økter i ${programName}$`)});
 await expect(trigger()).toHaveAttribute('aria-expanded','true');
 const header=group.locator('header'),headerBox=(await header.boundingBox())!;
 await header.click({position:{x:headerBox.width-75,y:headerBox.height-15}});
 await expect(card).toBeHidden();await expect(trigger()).toHaveAttribute('aria-expanded','false');
 await group.getByRole('button',{name:'Endre navn',exact:true}).click();const rename=page.getByRole('dialog',{name:'Endre navn på oppsett',exact:true});await expect(rename).toBeVisible();await rename.getByRole('button',{name:'Avbryt',exact:true}).click();await expect(trigger()).toHaveAttribute('aria-expanded','false');
 await trigger().focus();await page.keyboard.press('Enter');await expect(card).toBeVisible();await page.keyboard.press('Space');await expect(card).toBeHidden();await page.keyboard.press('Space');await expect(card).toBeVisible();
 await card.scrollIntoViewIfNeeded();await page.screenshot({path:`.local/training-overview-cards/${mobile?'mobile-dark':'desktop-light'}.png`,fullPage:false,animations:'disabled'});
 if(!mobile){const popupPromise=page.context().waitForEvent('page');await card.getByRole('link',{name,exact:true}).click({modifiers:['Control']});const popup=await popupPromise;await popup.waitForURL(`**/training/workouts/${template.id}`);await popup.close();await expect(page).toHaveURL('/training');}
 const cardBox=(await card.boundingBox())!;await card.click({position:{x:cardBox.width/2,y:cardBox.height-20}});await expect(page).toHaveURL(`/training/workouts/${template.id}`);await expect(main.getByRole('heading',{name,exact:true})).toBeVisible();
 await page.goto('/training');
 await group.getByRole('button',{name:'Arkiver oppsett',exact:true}).click();await expect(group).toHaveCount(0);await main.getByRole('button',{name:'Arkiverte',exact:true}).click();await expect(group).toBeVisible();await group.getByRole('button',{name:'Åpne oppsett igjen',exact:true}).click();await expect(group).toHaveCount(0);
 await main.getByRole('button',{name:'Aktive',exact:true}).click();await expect(card).toBeVisible();await page.emulateMedia({colorScheme:mobile?'light':'dark'});await expect(page.locator('html')).toHaveClass(mobile?/light/:/dark/);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
});
