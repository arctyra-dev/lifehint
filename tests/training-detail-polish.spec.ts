import {test,expect,type Page} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {assertTestDatabase} from '../scripts/local';

test.use({serviceWorkers:'block',trace:'off',actionTimeout:15000});test.setTimeout(120000);
const target=JSON.parse(readFileSync('.local/test-env.json','utf8')) as {databaseUrl:string;apiUrl:string;serviceKey:string};
assertTestDatabase(target.databaseUrl);if(new URL(target.apiUrl).port!=='55331')throw Error('Unexpected synthetic Auth target');
const db=postgres(target.databaseUrl,{max:1,prepare:false}),admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const token=crypto.randomUUID().slice(0,8),email=`detail-polish-${token}@synthetic.test`,headers={Origin:'http://localhost:3018'},definitions:string[]=[];let owner:string;
test.beforeAll(async()=>{const result=await admin.auth.admin.createUser({email,email_confirm:true});if(result.error||!result.data.user)throw Error('Synthetic setup failed');owner=result.data.user.id;await db`insert into public.profiles(user_id,is_demo,display_name) values(${owner},true,'Syntetisk detaljkontroll')`;});
test.afterAll(async()=>{if(owner)await admin.auth.admin.deleteUser(owner);for(const id of definitions)await db`delete from public.exercises where id=${id}`;await db.end();});
async function login(page:Page){const link=await admin.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw Error('Synthetic login failed');expect((await page.request.post('/api/auth/verify',{data:{email,token:link.data.properties.email_otp},headers})).status()).toBe(200);}


async function openProgram(page:Page,name:string){const group=page.locator('main#main').getByRole('region',{name:`Oppsett ${name}`,exact:true});await expect(group).toBeVisible();const closed=group.getByRole('button',{name:`Vis økter i ${name}`,exact:true});if(await closed.isVisible())await closed.click();}

for(const mobile of [false,true])test(`badge versions, compact guidance and detail-only archive ${mobile?'mobile dark':'desktop light'}`,async({page})=>{
 await page.setViewportSize(mobile?{width:390,height:844}:{width:1365,height:980});await page.emulateMedia({colorScheme:mobile?'dark':'light'});await login(page);
 const errors:string[]=[];page.on('pageerror',failure=>errors.push(failure.message));
 const post=async(path:string,data:object)=>{const response=await page.request.post(`/api/${path}`,{data:{...data,requestId:crypto.randomUUID()},headers});expect(response.ok()).toBe(true);return (await response.json()).data;};
 const suffix=`${token}-${mobile?'m':'d'}`,name=`Syntetisk detaljøkt ${suffix}`,program=await post('workout-programs',{name:`Syntetisk detaljoppsett ${suffix}`});
 const definition=await post('exercises',{name:`Syntetisk veiledning ${suffix}`,share:true});definitions.push(definition.id);
 const exercises=[{name:'Syntetisk langt øvelsesnavn med veiledning og håndtak',exerciseId:definition.id,guidanceUrl:'https://example.com/synthetic-guide',description:'Syntetisk opprinnelig opplegg',weightKg:0,sets:3,repetitions:8,durationSeconds:60},{name:'Syntetisk andreøvelse',description:''}];
 const initial=await post('workout-templates',{name,programId:program.id,exercises});let latest=initial;
 for(let number=2;number<=21;number++)latest=await post(`workout-templates/${initial.id}/versions`,{name,exercises:[{...exercises[0],weightKg:number},exercises[1]],expectedRevision:latest.revision});
 const path=`/training/workouts/${initial.id}`,main=page.locator('main#main');
 await page.goto('/training');const group=main.getByRole('region',{name:`Oppsett ${program.name}`,exact:true}),card=group.getByRole('article',{name,exact:true});
 await openProgram(page,program.name);await expect(card).toBeVisible();await expect(card.getByRole('button')).toHaveCount(0);await expect(main).not.toContainText('Antall gjennomføringer inkluderer');
 const rename=group.getByRole('button',{name:'Endre navn',exact:true}),title=group.locator('h2');
 await expect(rename).toHaveText('');const r=(await rename.boundingBox())!,t=(await title.boundingBox())!;expect(r.x).toBeGreaterThanOrEqual(t.x+t.width);expect(Math.abs(r.y+r.height/2-(t.y+t.height/2))).toBeLessThan(10);
 await rename.click();await expect(page.getByRole('dialog',{name:'Endre navn på oppsett'})).toBeVisible();await page.getByRole('dialog',{name:'Endre navn på oppsett'}).getByRole('button',{name:'Avbryt',exact:true}).click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`.local/training-detail-polish/overview-${mobile?'mobile-dark':'desktop-light'}.png`,fullPage:false,animations:'disabled'});
 await page.goto(`/training/programs/${program.id}`);
 const programHeading = main.getByRole('heading', {name: program.name, exact: true});
 await expect(programHeading).toBeVisible({timeout: 30_000});
 await expect(main).not.toContainText('Antall gjennomføringer inkluderer');
 const pageRename=main.getByRole('button',{name:'Endre navn',exact:true});await expect(pageRename).toHaveText('');const pr=(await pageRename.boundingBox())!,pt=(await programHeading.boundingBox())!;expect(pr.x).toBeGreaterThanOrEqual(pt.x+pt.width);expect(Math.abs(pr.y+pr.height/2-(pt.y+pt.height/2))).toBeLessThan(10);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`.local/training-detail-polish/program-${mobile?'mobile-dark':'desktop-light'}.png`,fullPage:false,animations:'disabled'});
 await page.goto(path);const badge=main.getByRole('button',{name:'Velg versjon',exact:true});await expect(badge).toContainText('Versjon 21');await expect(main.getByRole('combobox')).toHaveCount(0);await expect(main.getByRole('region',{name:'Øktversjoner',exact:true})).toHaveCount(0);
 const exerciseDisclosure=main.getByRole('button',{name:'Øvelser',exact:true});
 await exerciseDisclosure.press('Enter');await expect(exerciseDisclosure).toHaveAttribute('aria-expanded','false');
 await expect(main.getByRole('list',{name:'Øvelser i rekkefølge',exact:true})).toBeHidden();
 await expect(main.getByRole('button',{name:'Gjennomføringer',exact:true})).toBeVisible();
 await exerciseDisclosure.press('Enter');await expect(main.getByRole('list',{name:'Øvelser i rekkefølge',exact:true})).toBeVisible();
 await badge.focus();await page.keyboard.press('Enter');await expect(page.getByRole('menu')).toBeVisible();await page.keyboard.press('Escape');await expect(badge).toBeFocused();
 await badge.click();await page.getByRole('menuitem',{name:'Eldre versjoner',exact:true}).click();await page.getByRole('menuitemradio',{name:`Versjon 1 · ${name}`,exact:true}).click();await expect(page).toHaveURL(`${path}?version=${initial.versionId}`);await expect(badge).toContainText('Versjon 1');
 const first=main.getByRole('list',{name:'Øvelser i rekkefølge',exact:true}).locator(':scope > li').first();await expect(first).toContainText('0 kg');await expect(main.getByRole('button',{name:/^Flytt /})).toHaveCount(0);
 await badge.click();await page.getByRole('menuitemradio',{name:'Opprinnelig kildeinnhold',exact:true}).click();await expect(page).toHaveURL(`${path}?version=original`);await expect(main.getByRole('button',{name:'Registrer gjennomføring',exact:true})).toBeDisabled();
 await badge.click();await page.getByRole('menuitemradio',{name:'Gjeldende versjon',exact:true}).click();await expect(page).toHaveURL(path);await expect(badge).toContainText('Versjon 21');
 const guide=first.getByRole('button',{name:`Se veiledning for ${exercises[0].name}`,exact:true}),grip=first.getByRole('button',{name:`Flytt ${exercises[0].name}`,exact:true});
 await expect(guide).toHaveText('');await expect(first.getByRole('button',{name:/ (opp|ned)$/})).toHaveCount(0);
 const g=(await guide.boundingBox())!,h=(await grip.boundingBox())!;expect(g.x+g.width).toBeLessThanOrEqual(h.x+1);expect(Math.abs(g.y-h.y)).toBeLessThan(2);
 await expect(first.getByRole('link',{name:`Åpne egen veiledning for ${exercises[0].name}`,exact:true})).toHaveAttribute('rel','noopener noreferrer');
 for(const icon of ['dumbbell','layers','repeat-2','timer'])await expect(first.locator(`.lucide-${icon}`)).toBeVisible();
 await guide.click();await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(guide).toBeFocused();
 await page.screenshot({path:`.local/training-detail-polish/${mobile?'mobile-dark':'desktop-light'}.png`,fullPage:false,animations:'disabled'});
 // Archiving a historical view changes status while keeping its pinned content.
 await badge.click();await page.getByRole('menuitem',{name:'Eldre versjoner',exact:true}).click();await page.getByRole('menuitemradio',{name:`Versjon 1 · ${name}`,exact:true}).click();await expect(badge).toContainText('Versjon 1');
 const attempts:string[]=[];await page.route(`**/api/workout-templates/${initial.id}`,async route=>{if(route.request().method()==='PATCH'){attempts.push(route.request().postDataJSON().requestId);if(attempts.length===1){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'SYNTHETIC',message:'Syntetisk arkivfeil'}})});return;}}await route.continue();});
 await main.getByRole('button',{name:'Arkiver økt',exact:true}).click();await expect(main).toContainText('Syntetisk arkivfeil');await expect(badge).toContainText('Versjon 1');await main.getByRole('button',{name:'Prøv igjen',exact:true}).click();await expect(main.getByRole('button',{name:'Åpne økt igjen',exact:true})).toBeVisible();await expect(badge).toContainText('Versjon 1');await expect(first).toContainText('0 kg');expect(attempts[1]).toBe(attempts[0]);await page.unroute(`**/api/workout-templates/${initial.id}`);
 await page.reload();await expect(main.getByRole('button',{name:'Registrer gjennomføring',exact:true})).toBeDisabled();await page.goto('/training');await expect(card).toHaveCount(0);await main.getByRole('button',{name:'Arkiverte',exact:true}).click();await openProgram(page,program.name);await expect(card).toBeVisible();await expect(card.getByRole('button')).toHaveCount(0);await card.getByRole('link',{name,exact:true}).click();await main.getByRole('button',{name:'Åpne økt igjen',exact:true}).click();await expect(main.getByRole('button',{name:'Registrer gjennomføring',exact:true})).toBeEnabled();
 await page.emulateMedia({colorScheme:mobile?'light':'dark'});await expect(page.locator('html')).toHaveClass(mobile?/light/:/dark/);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
});

test('archive retry keeps its intent after a committed write loses its response and history refreshes',async({page})=>{
 await login(page);
 const post=async(path:string,data:object)=>{const response=await page.request.post(`/api/${path}`,{data:{...data,requestId:crypto.randomUUID()},headers});expect(response.ok()).toBe(true);return (await response.json()).data;};
 const template=await post('workout-templates',{name:`Syntetisk arkivretry ${token}`,exercises:[{name:'Syntetisk retryøvelse'}]});
 await post(`workout-templates/${template.id}/executions`,{versionId:template.versionId,observedAt:'2026-10-01T10:00:00Z',timeZone:'Europe/Oslo',notes:'Syntetisk før rettelse',exercises:[],activityId:null});
 await page.goto(`/training/workouts/${template.id}`);const main=page.locator('main#main'),attempts:{requestId:string;archived:boolean;expectedRevision:number}[]=[];
 await page.route(`**/api/workout-templates/${template.id}`,async route=>{if(route.request().method()==='PATCH'){attempts.push(route.request().postDataJSON());if(attempts.length===1){expect((await route.fetch()).status()).toBe(200);await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'SYNTHETIC',message:'Syntetisk tapt svar'}})});return;}}await route.continue();});
 await main.getByRole('button',{name:'Arkiver økt',exact:true}).click();await expect(main).toContainText('Syntetisk tapt svar');
 await main.getByRole('button',{name:'Rediger gjennomføring',exact:true}).click();const editor=page.getByRole('dialog',{name:'Rediger gjennomføring',exact:true});await editor.getByLabel('Merknad',{exact:true}).fill('Syntetisk rettet etter arkivering');await editor.getByRole('button',{name:'Lagre endringer',exact:true}).click();await expect(editor).toHaveCount(0);
 await expect(main.getByRole('button',{name:'Åpne økt igjen',exact:true})).toBeVisible();await main.getByRole('button',{name:'Prøv igjen',exact:true}).click();
 await expect(main.getByText('Syntetisk tapt svar',{exact:true})).toHaveCount(0);expect(attempts).toHaveLength(2);expect(attempts[1]).toMatchObject(attempts[0]);
 await expect(main.getByRole('button',{name:'Åpne økt igjen',exact:true})).toBeVisible();
 const actual=(await(await page.request.get(`/api/workout-templates/${template.id}`)).json()).data.template;expect(actual.archived).toBe(true);
});
