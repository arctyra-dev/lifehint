import {test,expect,type Page} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {assertTestDatabase} from '../scripts/local';

// Independent synthetic definitions and owner; real isolated Auth/API/DB.
test.use({serviceWorkers:'block',trace:'off',actionTimeout:15000});
test.setTimeout(120_000);
const target=JSON.parse(readFileSync('.local/test-env.json','utf8')) as {databaseUrl:string;apiUrl:string;serviceKey:string};
assertTestDatabase(target.databaseUrl);if(new URL(target.apiUrl).port!=='55331')throw Error('Unexpected test Auth');
const db=postgres(target.databaseUrl,{max:1,prepare:false}),admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const token=crypto.randomUUID().slice(0,8),email=`programs-${token}@synthetic.test`,exerciseIds:string[]=[];
let owner:string;
const headers={Origin:'http://localhost:3018'};
test.beforeAll(async()=>{const result=await admin.auth.admin.createUser({email,email_confirm:true});if(result.error||!result.data.user)throw Error('Synthetic setup failed');owner=result.data.user.id;await db`insert into public.profiles(user_id,is_demo,display_name) values(${owner},true,'Syntetisk treningsoppsett')`;});
test.afterAll(async()=>{if(owner)await admin.auth.admin.deleteUser(owner);for(const id of exerciseIds)await db`delete from public.exercises where id=${id}`;await db.end();});
async function login(page:Page){const result=await admin.auth.admin.generateLink({type:'magiclink',email});if(result.error)throw Error('Synthetic login failed');expect((await page.request.post('/api/auth/verify',{data:{email,token:result.data.properties.email_otp},headers})).status()).toBe(200);}


async function openProgram(page:Page,name:string){const group=page.locator('main#main').getByRole('region',{name:`Oppsett ${name}`,exact:true});await expect(group).toBeVisible();const closed=group.getByRole('button',{name:`Vis økter i ${name}`,exact:true});if(await closed.isVisible())await closed.click();}

for(const mobile of [false,true])test(`structured sessions and independent program archives ${mobile?'mobile dark':'desktop light'}`,async({page}, testInfo)=>{
 await page.setViewportSize(mobile?{width:390,height:844}:{width:1365,height:980});await page.emulateMedia({colorScheme:mobile?'dark':'light'});
 const errors:string[]=[];page.on('pageerror',failure=>errors.push(failure.message));await login(page);
 const suffix=`${token}-${mobile?'m':'d'}`,programNames=[`Syntetisk styrke ${suffix}`,`Syntetisk kettlebell ${suffix}`],exerciseNames=[`Syntetisk programtrekk A ${suffix}`,`Syntetisk programtrekk B ${suffix}`];
 for(const name of exerciseNames){const response=await page.request.post('/api/exercises',{data:{name,share:true,requestId:crypto.randomUUID()},headers});expect(response.status()).toBe(201);exerciseIds.push((await response.json()).data.id);}
 await page.goto('/training');
 for(const name of programNames){await page.getByRole('button',{name:'Nytt oppsett',exact:true}).click();const editor=page.getByRole('dialog',{name:'Nytt oppsett',exact:true});await editor.getByLabel('Navn på oppsettet').fill(name);await editor.getByRole('button',{name:'Lagre oppsett',exact:true}).click();await expect(editor).toHaveCount(0);await expect(page.getByRole('region',{name:`Oppsett ${name}`,exact:true})).toBeVisible();}
 const programA=page.getByRole('region',{name:`Oppsett ${programNames[0]}`,exact:true});
 await programA.getByRole('button',{name:`Ny økt i ${programNames[0]}`,exact:true}).click();const editor=page.getByRole('dialog',{name:'Ny treningsøkt',exact:true}),name=`Syntetisk strukturert økt ${suffix}`;
 await expect(editor.getByRole('combobox',{name:'Treningsoppsett',exact:true})).toContainText(programNames[0]);await editor.getByLabel('Navn på treningsøkten').fill(name);
 await editor.getByRole('button',{name:'Legg til øvelse',exact:true}).click();const picker=page.getByRole('dialog',{name:'Velg øvelse',exact:true});
 await picker.getByRole('searchbox',{name:'Søk etter øvelse'}).fill(`Syntetisk programtrekk`);
 const first=picker.getByRole('article',{name:exerciseNames[0],exact:true}),second=picker.getByRole('article',{name:exerciseNames[1],exact:true});await expect(first).toBeVisible();await expect(second).toBeVisible();
 const firstBox=await first.boundingBox(),secondBox=await second.boundingBox();expect(secondBox!.y).toBeGreaterThanOrEqual(firstBox!.y+firstBox!.height);expect(Math.abs(secondBox!.x-firstBox!.x)).toBeLessThan(2);
 await first.getByRole('button',{name:`Velg ${exerciseNames[0]}`,exact:true}).click();
 for(const [label,increments] of [['Antall sett',2],['Repetisjoner',9]] as const){const slider=editor.getByRole('slider',{name:`Øvelse 1: ${label}`,exact:true});await slider.focus();await page.keyboard.press('Home');for(let index=0;index<increments;index++)await page.keyboard.press('ArrowRight');}
 const duration=editor.getByRole('slider',{name:'Øvelse 1: Varighet',exact:true});await duration.focus();await page.keyboard.press('Home');for(let index=0;index<5;index++)await page.keyboard.press('ArrowRight');
 await editor.getByRole('checkbox',{name:'Øvelse 1: Dropsett',exact:true}).check();
 await editor.getByRole('spinbutton',{name:'Øvelse 1, trinn 1: Vekt (kg)',exact:true}).fill('20');await editor.getByRole('button',{name:'Øvelse 1, trinn 1: Velg 8 for repetisjoner',exact:true}).click();
 await editor.getByRole('button',{name:'Legg til trinn',exact:true}).click();await editor.getByRole('spinbutton',{name:'Øvelse 1, trinn 2: Vekt (kg)',exact:true}).fill('99');
 await editor.getByRole('button',{name:'Legg til trinn',exact:true}).click();await editor.getByRole('spinbutton',{name:'Øvelse 1, trinn 3: Vekt (kg)',exact:true}).fill('12.5');await editor.getByRole('button',{name:'Øvelse 1, trinn 3: Velg 5 for repetisjoner',exact:true}).click();await editor.getByRole('button',{name:'Øvelse 1, trinn 3: Øk repetisjoner',exact:true}).click();
 await editor.getByRole('button',{name:'Legg til trinn',exact:true}).click();await editor.getByRole('spinbutton',{name:'Øvelse 1, trinn 4: Vekt (kg)',exact:true}).fill('0');
 await editor.getByRole('button',{name:'Fjern trinn 2',exact:true}).click();await expect(editor.getByRole('spinbutton',{name:'Øvelse 1, trinn 2: Vekt (kg)',exact:true})).toHaveValue('12.5');await expect(editor.getByRole('spinbutton',{name:'Øvelse 1, trinn 3: Vekt (kg)',exact:true})).toHaveValue('0');
 expect(await editor.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
 await page.screenshot({path:testInfo.outputPath(`program-dropset-${mobile?'mobile-dark':'desktop-light'}.png`),animations:'disabled'});
 await editor.getByRole('slider',{name:'Øvelse 1: Antall sett',exact:true}).scrollIntoViewIfNeeded();
 await page.screenshot({path:testInfo.outputPath(`program-prescription-${mobile?'mobile-dark':'desktop-light'}.png`),animations:'disabled'});
 await editor.getByLabel('Beskrivelse for øvelse 1').fill('Syntetisk privat beskrivelse uten doser.');
 await editor.getByRole('button',{name:'Legg til øvelse',exact:true}).click();await picker.getByRole('searchbox',{name:'Søk etter øvelse'}).fill(exerciseNames[1]);await picker.getByRole('button',{name:`Velg ${exerciseNames[1]}`,exact:true}).click();
 await editor.getByRole('checkbox',{name:'Øvelse 2: Dropsett',exact:true}).check();await editor.getByRole('spinbutton',{name:'Øvelse 2, trinn 1: Vekt (kg)',exact:true}).fill('25');await editor.getByRole('checkbox',{name:'Øvelse 2: Dropsett',exact:true}).uncheck();
 await editor.getByRole('button',{name:'Flytt øvelse 2 opp',exact:true}).click();await editor.getByRole('button',{name:'Lagre treningsøkt',exact:true}).click();await expect(editor).toHaveCount(0);
 const card=page.getByRole('article',{name,exact:true});await expect(programA.getByRole('article',{name,exact:true})).toBeVisible();
 const templates=(await(await page.request.get('/api/workout-templates')).json()).data.templates,template=templates.find((item:{name:string})=>item.name===name);
 const saved=(await(await page.request.get(`/api/workout-templates/${template.id}`)).json()).data.template;
 expect(saved.exercises[0]).toMatchObject({name:exerciseNames[1]});expect(saved.exercises[0]).not.toHaveProperty('sets');expect(saved.exercises[0]).not.toHaveProperty('dropset');
 expect(saved.exercises[1]).toMatchObject({name:exerciseNames[0],sets:3,repetitions:10,durationSeconds:90,dropset:{steps:[{weightKg:20,repetitions:8},{weightKg:12.5,repetitions:6},{weightKg:0}]},description:'Syntetisk privat beskrivelse uten doser.'});
 await card.getByRole('link',{name,exact:true}).click();const detail=page.locator('main#main');await expect(detail.getByRole('heading',{name,exact:true})).toBeVisible();for(const text of ['3 sett','10 repetisjoner','1 min 30 sek','Trinn 1','20 kg','12,5 kg','0 kg'])await expect(detail).toContainText(text);await detail.getByRole('navigation',{name:'Brødsmuler'}).getByRole('link',{name:'Trening',exact:true}).click();
 const otherName=`Syntetisk arkivert enkeltøkt ${suffix}`,other=(await(await page.request.post('/api/workout-templates',{data:{name:otherName,programId:template.programId,exercises:[{name:'Syntetisk historisk tekst',description:'Behold denne teksten'}],requestId:crypto.randomUUID()},headers})).json()).data;
 await page.request.patch(`/api/workout-templates/${other.id}`,{data:{archived:true,expectedRevision:other.revision,requestId:crypto.randomUUID()},headers});
 const [activity]=await db`insert into public.activities(user_id,name,type,start_at,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},'Syntetisk programaktivitet','strength_training','2026-10-01T10:00:00Z',600,'{"provider":"garmin"}','garmin',${crypto.randomUUID()},'Europe/Oslo') returning id`;
 expect((await page.request.put(`/api/activities/${activity.id}/workout`,{data:{templateId:template.id,expectedRevision:0,requestId:crypto.randomUUID()},headers})).status()).toBe(200);
 await page.reload();await openProgram(page,programNames[0]);await expect(card).toContainText('1 gjennomføring');await programA.getByRole('button',{name:'Arkiver oppsett',exact:true}).click();await expect(programA).toHaveCount(0);
 await page.getByRole('button',{name:'Arkiverte',exact:true}).click();await openProgram(page,programNames[0]);await expect(programA.getByRole('article')).toHaveCount(2);await expect(card).toContainText('1 gjennomføring');await expect(page.getByRole('article',{name:otherName,exact:true})).toBeVisible();
 expect((await(await page.request.get(`/api/activities/${activity.id}/workout`)).json()).data.archived).toBe(true);
 await programA.locator('header').scrollIntoViewIfNeeded();await page.screenshot({path:testInfo.outputPath(`program-archive-${mobile?'mobile-dark':'desktop-light'}.png`),animations:'disabled'});
 await programA.getByRole('button',{name:'Åpne oppsett igjen',exact:true}).click();await expect(card).toHaveCount(0);await expect(page.getByRole('article',{name:otherName,exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Aktive',exact:true}).click();await openProgram(page,programNames[0]);await expect(card).toContainText('1 gjennomføring');await expect(page.getByRole('article',{name:otherName,exact:true})).toHaveCount(0);
 await expect(card.getByRole('combobox')).toHaveCount(0);const current=(await(await page.request.get(`/api/workout-templates/${template.id}`)).json()).data.template;expect((await page.request.patch(`/api/workout-templates/${template.id}/program`,{data:{programId:(await(await page.request.get('/api/workout-programs')).json()).data.programs.find((item:{name:string})=>item.name===programNames[1]).id,expectedRevision:current.revision,requestId:crypto.randomUUID()},headers})).status()).toBe(200);await page.reload();await openProgram(page,programNames[1]);await expect(page.getByRole('region',{name:`Oppsett ${programNames[1]}`,exact:true}).getByRole('article',{name,exact:true})).toBeVisible();
 await page.reload();await openProgram(page,programNames[1]);await expect(card).toContainText('1 gjennomføring');await page.emulateMedia({colorScheme:mobile?'light':'dark'});await expect(page.locator('html')).toHaveClass(mobile?/light/:/dark/);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
});

test('program endpoints require authentication and never cache',async({request})=>{const response=await request.get('/api/workout-programs');expect(response.status()).toBe(401);expect(response.headers()['cache-control']).toContain('no-store');});
