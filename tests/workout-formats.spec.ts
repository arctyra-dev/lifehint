import {test,expect,type Page,type Locator} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {assertTestDatabase} from '../scripts/local';

// Independent synthetic owner/definitions; real isolated Auth/API/DB.
test.use({serviceWorkers:'block',trace:'off',actionTimeout:15000});test.setTimeout(120000);
const target=JSON.parse(readFileSync('.local/test-env.json','utf8')) as {databaseUrl:string;apiUrl:string;serviceKey:string};
assertTestDatabase(target.databaseUrl);if(new URL(target.apiUrl).port!=='55331')throw Error('Unexpected Auth');
const db=postgres(target.databaseUrl,{max:1,prepare:false}),admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const token=crypto.randomUUID().slice(0,8),email=`formats-${token}@synthetic.test`,headers={Origin:'http://localhost:3018'},exerciseIds:string[]=[];let owner:string;
test.beforeAll(async()=>{const result=await admin.auth.admin.createUser({email,email_confirm:true});if(result.error||!result.data.user)throw Error('Synthetic setup failed');owner=result.data.user.id;await db`insert into public.profiles(user_id,is_demo,display_name) values(${owner},true,'Syntetisk øktformer')`;});
test.afterAll(async()=>{if(owner)await admin.auth.admin.deleteUser(owner);for(const id of exerciseIds)await db`delete from public.exercises where id=${id}`;await db.end();});
async function login(page:Page){const link=await admin.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw Error('Synthetic login failed');expect((await page.request.post('/api/auth/verify',{data:{email,token:link.data.properties.email_otp},headers})).status()).toBe(200);}
async function chooseSlider(page:Page,scope:Locator,name:string,increments:number){const slider=scope.getByRole('slider',{name,exact:true});await slider.focus();await page.keyboard.press('Home');for(let i=0;i<increments;i++)await page.keyboard.press('ArrowRight');return slider;}
async function chooseExercise(page: Page, editor: Locator, name: string, position = 1) {
 await editor.getByRole('button', {name: 'Legg til øvelse', exact: true}).click();
 const picker = page.getByRole('dialog', {name: 'Velg øvelse', exact: true});
 await picker.getByRole('searchbox', {name: 'Søk etter øvelse'}).fill(name);
 await picker.getByRole('button', {name: `Velg ${name}`, exact: true}).click();
 await expect(picker).toHaveCount(0);
 await expect(editor.getByRole('group', {name: `Øvelse ${position}: ${name}`, exact: true})).toBeFocused();
}

for(const mobile of [false,true])test(`nested programs, optional sliders and whole-session formats ${mobile?'mobile dark':'desktop light'}`,async({page}, testInfo)=>{
 await page.setViewportSize(mobile?{width:390,height:844}:{width:1365,height:980});await page.emulateMedia({colorScheme:mobile?'dark':'light'});const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await login(page);
 const suffix=`${token}-${mobile?'m':'d'}`,names=[`Syntetisk format A ${suffix}`,`Syntetisk format B ${suffix}`],programName=`Syntetisk ny fra økt ${suffix}`,workoutName=`Syntetisk AMRAP ${suffix}`;
 for(const name of names){const response=await page.request.post('/api/exercises',{data:{name,share:true,requestId:crypto.randomUUID()},headers});expect(response.status()).toBe(201);exerciseIds.push((await response.json()).data.id);}
 await page.goto('/training');await page.getByRole('button',{name:'Ny treningsøkt',exact:true}).click();const editor=page.getByRole('dialog',{name:'Ny treningsøkt',exact:true});await editor.getByLabel('Navn på treningsøkten').fill(workoutName);
 const programs=editor.getByRole('combobox',{name:'Treningsoppsett',exact:true});await programs.click();await expect(page.getByRole('option').last()).toContainText('Nytt oppsett');await page.getByRole('option',{name:'Nytt oppsett',exact:true}).click();
 const nested=page.getByRole('dialog',{name:'Nytt oppsett',exact:true});await expect(nested).toBeVisible();await nested.getByLabel('Navn på oppsettet').fill('Syntetisk forkastet');let confirmations=0;page.on('dialog',async dialog=>{confirmations++;await dialog.dismiss();});await nested.getByRole('button',{name:'Avbryt',exact:true}).click();await expect(nested).toHaveCount(0);await expect(programs).toBeFocused();await expect(editor.getByLabel('Navn på treningsøkten')).toHaveValue(workoutName);expect(confirmations).toBe(0);
 await programs.click();await page.getByRole('option',{name:'Nytt oppsett',exact:true}).click();await nested.getByLabel('Navn på oppsettet').fill(programName);await nested.getByRole('button',{name:'Lagre oppsett',exact:true}).click();await expect(nested).toHaveCount(0);await expect(programs).toContainText(programName);await expect(editor.getByLabel('Navn på treningsøkten')).toHaveValue(workoutName);
 await chooseExercise(page,editor,names[0]);const sets=editor.getByRole('slider',{name:'Øvelse 1: Antall sett',exact:true});await sets.focus();await expect(sets).toHaveAttribute('aria-valuetext','Ikke valgt');
 const track=sets.locator('xpath=ancestor::*[@data-slot="slider"]');await track.scrollIntoViewIfNeeded();const bounds=(await track.boundingBox())!;await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height/2);expect(Number(await sets.getAttribute('aria-valuenow'))).toBeGreaterThan(1);await editor.getByRole('button',{name:'Øvelse 1: Fjern antall sett',exact:true}).click();await expect(sets).toHaveAttribute('aria-valuetext','Ikke valgt');const resetBounds=(await track.boundingBox())!;await page.mouse.click(resetBounds.x+1,resetBounds.y+resetBounds.height/2);await expect(sets).toHaveAttribute('aria-valuenow','1');await expect(sets).not.toHaveAttribute('aria-valuetext','Ikke valgt');
 await chooseSlider(page,editor,'Øvelse 1: Antall sett',2);await chooseSlider(page,editor,'Øvelse 1: Repetisjoner',9);await chooseSlider(page,editor,'Øvelse 1: Varighet',5);
 await editor.getByRole('button',{name:'AMRAP for hele økten',exact:true}).click();await expect(sets).toHaveCount(0);await expect(editor.getByRole('button',{name:'AMRAP',exact:true})).toHaveAttribute('aria-pressed','true');await chooseSlider(page,editor,'Økt: Tidsramme',9);
 await editor.getByRole('button',{name:'Vanlig økt',exact:true}).click();await expect(sets).toHaveAttribute('aria-valuenow','3');await expect(editor.getByRole('slider',{name:'Øvelse 1: Varighet',exact:true})).toHaveAttribute('aria-valuenow','90');
 await editor.getByRole('button',{name:'Intervaller',exact:true}).click();await chooseSlider(page,editor,'Økt: Arbeidstid',7);await chooseSlider(page,editor,'Økt: Pause',0);await chooseSlider(page,editor,'Økt: Runder',3);await expect(editor.getByRole('slider',{name:'Øvelse 1: Varighet',exact:true})).toHaveCount(0);
 await editor.getByRole('button',{name:'AMRAP',exact:true}).click();const time=editor.getByRole('slider',{name:'Økt: Tidsramme',exact:true});await expect(time).toHaveAttribute('aria-valuenow','600');await chooseExercise(page,editor,names[1],2);await editor.getByRole('checkbox',{name:'Øvelse 2: Til utmattelse',exact:true}).check();
 expect(await editor.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await time.scrollIntoViewIfNeeded();await page.screenshot({path:testInfo.outputPath(`workout-amrap-${mobile?'mobile-dark':'desktop-light'}.png`),animations:'disabled'});
 let release!:()=>void,started=false;const gate=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/workout-templates',async route=>{if(route.request().method()==='POST'){started=true;await gate;}await route.continue();});
 try{await editor.getByRole('button',{name:'Lagre treningsøkt',exact:true}).click();await expect.poll(()=>started).toBe(true);await expect(time).toBeDisabled();const before=await time.getAttribute('aria-valuenow');await time.dispatchEvent('keydown',{key:'ArrowRight'});await expect(time).toHaveAttribute('aria-valuenow',before!);}finally{release();}
 await expect(editor).toHaveCount(0);await page.unroute('**/api/workout-templates');const templates=(await(await page.request.get('/api/workout-templates')).json()).data.templates,template=templates.find((item:{name:string})=>item.name===workoutName),detail=(await(await page.request.get(`/api/workout-templates/${template.id}`)).json()).data.template;
 expect(detail.format).toEqual({type:'amrap',durationSeconds:600});expect(detail.programName).toBe(programName);expect(detail.exercises[0]).toMatchObject({repetitions:10,durationSeconds:90});expect(detail.exercises[0]).not.toHaveProperty('sets');expect(detail.exercises[1]).toMatchObject({repetitionMode:'to_failure'});expect(detail.exercises[1]).not.toHaveProperty('repetitions');
 await page.reload();const card=page.getByRole('article',{name:workoutName,exact:true});await card.getByRole('link',{name:workoutName,exact:true}).click();const saved=page.locator('main#main');await expect(saved.getByRole('heading',{name:workoutName,exact:true})).toBeVisible();await expect(saved).toContainText('AMRAP');await expect(saved).toContainText('10 min');await expect(saved).toContainText('Til utmattelse');await saved.getByRole('navigation',{name:'Brødsmuler'}).getByRole('link',{name:'Trening',exact:true}).click();
 await page.getByRole('button',{name:'Ny treningsøkt',exact:true}).click();await editor.getByLabel('Navn på treningsøkten').fill(`Syntetisk intervall ${suffix}`);await editor.getByRole('button',{name:'Intervaller',exact:true}).click();await chooseSlider(page,editor,'Økt: Arbeidstid',7);await chooseSlider(page,editor,'Økt: Pause',0);await chooseSlider(page,editor,'Økt: Runder',3);await chooseExercise(page,editor,names[0]);
 const repetitions = await chooseSlider(page, editor, 'Øvelse 1: Repetisjoner', 4);
 await expect(repetitions).toHaveAttribute('aria-valuenow', '5');
 await editor.getByRole('button',{name:'Lagre treningsøkt',exact:true}).click();await expect(editor).toHaveCount(0);
 const interval=(await(await page.request.get('/api/workout-templates')).json()).data.templates.find((item:{name:string})=>item.name===`Syntetisk intervall ${suffix}`),intervalDetail=(await(await page.request.get(`/api/workout-templates/${interval.id}`)).json()).data.template;
 expect(intervalDetail.format).toEqual({type:'intervals',workSeconds:40,restSeconds:0,rounds:4});expect(intervalDetail.exercises[0]).toMatchObject({repetitions:5});expect(intervalDetail.exercises[0]).not.toHaveProperty('sets');expect(intervalDetail.exercises[0]).not.toHaveProperty('durationSeconds');expect(errors).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
