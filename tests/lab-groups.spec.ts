import {test,expect,type Page,type Locator} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {assertTestDatabase} from '../scripts/local';
test.use({serviceWorkers:'block',trace:'off',hasTouch:true,actionTimeout:15000});test.setTimeout(120000);
const target=JSON.parse(readFileSync('.local/test-env.json','utf8')) as {databaseUrl:string;apiUrl:string;serviceKey:string};assertTestDatabase(target.databaseUrl);if(new URL(target.apiUrl).port!=='55331')throw Error('Wrong isolated auth');
const db=postgres(target.databaseUrl,{max:1,prepare:false}),admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}),owners:string[]=[],headers={Origin:'http://localhost:3018'};
test.afterAll(async()=>{for(const id of owners)await admin.auth.admin.deleteUser(id);await db.end();});
async function login(page:Page){const email=`lab-groups-${crypto.randomUUID()}@synthetic.test`,user=await admin.auth.admin.createUser({email,email_confirm:true});if(user.error||!user.data.user)throw Error('Synthetic owner failed');const id=user.data.user.id;owners.push(id);await db`insert into public.profiles(user_id,is_demo,display_name) values(${id},true,'Syntetiske prøvesvargrupper')`;const link=await admin.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw Error('Synthetic login failed');expect((await page.request.post('/api/auth/verify',{data:{email,token:link.data.properties.email_otp},headers})).status()).toBe(200);}
async function drag(page:Page,from:Locator,to:Locator,touch:boolean){
 await expect(from).toBeEnabled();await expect(to).toBeEnabled();
 await page.mouse.move(0,0);
 await from.evaluate(node=>{node.scrollIntoView({block:'start',behavior:'instant'});window.scrollBy(0,-100);});const a=(await from.boundingBox())!,b=(await to.boundingBox())!,start={x:a.x+a.width/2,y:a.y+a.height/2},end={x:b.x+b.width/2,y:b.y+b.height/2};
 const viewport=page.viewportSize()!;for(const point of [start,end]){expect(point.x).toBeGreaterThanOrEqual(0);expect(point.x).toBeLessThan(viewport.width);expect(point.y).toBeGreaterThanOrEqual(0);expect(point.y).toBeLessThan(viewport.height);}
 await expect.poll(()=>from.evaluate((node,point)=>{
  const target=document.elementFromPoint(point.x,point.y);
  return node.contains(target)?'handle':target?.closest('[data-sonner-toast]')?'notification':target?.outerHTML.slice(0,180);
 },start)).toBe('handle');
 if(touch){
  const cdp=await page.context().newCDPSession(page);
  try {
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...start,id:1}]});
   for(let index=1;index<=10;index++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x+(end.x-start.x)*index/10,y:start.y+(end.y-start.y)*index/10,id:1}]});
   await expect(from.locator('xpath=ancestor::*[@data-lab-group-id][1]')).toHaveAttribute('data-dragging','true',{timeout:3000});
   await expect(to.locator('xpath=ancestor::*[@data-lab-group-id][1]')).toHaveAttribute('data-drop-after','true',{timeout:3000});
  } finally {
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await cdp.detach();
  }
 }
 else{await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:12});await page.mouse.up();}
}
for(const mobile of [false,true])test(`custom lab groups and exact membership persist ${mobile?'mobile touch dark':'desktop pointer light'}`,async({page})=>{
 await page.setViewportSize(mobile?{width:390,height:844}:{width:1365,height:980});await page.emulateMedia({colorScheme:mobile?'dark':'light'});await login(page);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 const post=async(path:string,data:object)=>{const response=await page.request.post(`/api/${path}`,{data:{...data,requestId:crypto.randomUUID()},headers});expect(response.status()).toBe(201);return (await response.json()).data;};
 const a=await post('lab-result-groups',{name:'Syntetisk A'}),hidden=await post('lab-result-groups',{name:'Syntetisk tom mellomgruppe'}),b=await post('lab-result-groups',{name:'Syntetisk B'});
 const original=await post('health-records',{kind:'lab',name:'Syntetisk uklassifisert prøve',notes:'Syntetisk notat',value:'0,50',operator:'<',unit:'kU/L',referenceRange:'< 0,45 kU/L'});
 const read=async()=>((await(await page.request.get('/api/lab-result-groups')).json()).data.groups as {id:string;revision:number}[]);
 const order=async()=>(await read()).map(group=>group.id);
 await page.goto('/health?section=labs');const main=page.locator('main#main'),list=main.getByRole('list',{name:'Prøvesvargrupper i rekkefølge',exact:true}),group=(id:string)=>list.locator(`[data-lab-group-id="${id}"]`),grip=(item:{id:string;name:string})=>group(item.id).getByRole('button',{name:`Flytt gruppe ${item.name}`,exact:true});
 const heading=main.getByRole('heading',{name:'Prøvesvar og undersøkelser',exact:true,level:2});
 await expect(heading).toBeFocused();await expect(heading.getByRole('button')).toHaveCount(0);
 await expect(main.getByRole('region',{name:'Prøvesvar uten gruppe',exact:true})).toContainText(original.name);
 const ungrouped=main.getByRole('region',{name:'Prøvesvar uten gruppe',exact:true}),toggle=(id:string)=>group(id).getByRole('heading',{level:3}).first().getByRole('button');
 await expect(ungrouped.getByRole('button',{name:'Uten gruppe',exact:true})).toHaveAttribute('aria-expanded','false');await expect(ungrouped.getByRole('article',{name:original.name,exact:true})).toBeHidden();
 await ungrouped.getByRole('button',{name:'Uten gruppe',exact:true}).focus();await page.keyboard.press('Space');await expect(ungrouped.getByRole('article',{name:original.name,exact:true})).toBeVisible();
 await expect(list.getByRole('listitem')).toHaveCount(0);
 await main.getByRole('button',{name:'Opprett gruppe',exact:true}).click();let dialog=page.getByRole('dialog');await dialog.getByLabel('Gruppenavn',{exact:true}).fill('Min syntetiske egengruppe');await dialog.getByRole('button',{name:'Opprett gruppe',exact:true}).click();await expect(dialog).toHaveCount(0);await expect.poll(async()=>(await read()).length).toBe(4);
 const extra=(await read())[3];await expect(list.getByRole('listitem')).toHaveCount(0);
 await main.getByRole('button',{name:'Legg til prøvesvar',exact:true}).click();dialog=page.getByRole('dialog');await expect(dialog.getByRole('checkbox',{name:'Til gjennomgang',exact:true})).toHaveCount(0);await dialog.getByRole('combobox',{name:'Gruppe',exact:true}).click();
 for(const name of [a.name,hidden.name,b.name,'Min syntetiske egengruppe'])await expect(page.getByRole('option',{name,exact:true})).toBeVisible();
 await page.getByRole('option',{name:a.name,exact:true}).click();await dialog.getByLabel('Navn',{exact:true}).fill('Syntetisk prøve i gruppe');await dialog.getByLabel('Verdi',{exact:true}).fill('spor');await dialog.getByLabel('Referanseområde (valgfritt)',{exact:true}).fill('Syntetisk referanse: 1–3');await dialog.getByRole('button',{name:'Lagre opplysning',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(group(a.id)).toContainText('Syntetisk prøve i gruppe');
 const createdCard=group(a.id).getByRole('article',{name:'Syntetisk prøve i gruppe',exact:true});
 await expect(toggle(a.id)).toHaveAttribute('aria-expanded','false');await expect(createdCard).toBeHidden();await toggle(a.id).click();await expect(createdCard).toBeVisible();
 await expect(createdCard.locator('dl > div').filter({has:page.getByText('Resultat',{exact:true})})).toContainText('spor');await expect(createdCard.locator('dl > div').filter({has:page.getByText('Referanseområde',{exact:true})})).toContainText('Syntetisk referanse: 1–3');
 await main.getByRole('button',{name:`Rediger ${original.name}`,exact:true}).click();dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Verdi',{exact:true})).toHaveValue('0,50');await expect(dialog.getByLabel('Referanseområde (valgfritt)',{exact:true})).toHaveValue('< 0,45 kU/L');await dialog.getByLabel('Referanseområde (valgfritt)',{exact:true}).fill('> 0,75 kU/L');await dialog.getByRole('combobox',{name:'Gruppe',exact:true}).click();await page.getByRole('option',{name:b.name,exact:true}).click();await dialog.getByRole('button',{name:'Lagre opplysning',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(group(b.id)).toContainText(original.name);
 const editedCard=group(b.id).getByRole('article',{name:original.name,exact:true});
 await expect(toggle(b.id)).toHaveAttribute('aria-expanded','false');await expect(editedCard).toBeHidden();await toggle(b.id).press('Space');await expect(editedCard).toBeVisible();
 await toggle(a.id).press('Space');await expect(createdCard).toBeHidden();await expect(editedCard).toBeVisible();await toggle(a.id).press('Space');
 await expect(editedCard.locator('dl > div').filter({has:page.getByText('Resultat',{exact:true})})).toContainText('< 0,50 kU/L');await expect(editedCard.locator('dl > div').filter({has:page.getByText('Referanseområde',{exact:true})})).toContainText('> 0,75 kU/L');
 const detail=(await(await page.request.get(`/api/health-records/${original.id}`)).json()).data.record;expect(detail).toMatchObject({labGroupId:b.id,value:'0,50',operator:'<',unit:'kU/L',referenceRange:'> 0,75 kU/L',source:{externalId:original.source.externalId}});
 await expect(main.getByRole('region',{name:'Prøvesvar uten gruppe',exact:true})).toHaveCount(0);
 await expect(group(hidden.id)).toHaveCount(0);
 await grip(a).focus();await grip(a).press('ArrowDown');await expect.poll(order).toEqual([b.id,hidden.id,a.id,extra.id]);await expect(grip(a)).toBeFocused();
 await expect(createdCard).toBeVisible();await expect(editedCard).toBeVisible();
 await toggle(a.id).press('Space');await toggle(b.id).press('Space');await expect(createdCard).toBeHidden();await expect(editedCard).toBeHidden();
 await drag(page,grip(b),grip(a),mobile);await expect.poll(order).toEqual([a.id,hidden.id,b.id,extra.id]);await expect(grip(b)).toBeFocused();
 await toggle(a.id).press('Space');await toggle(b.id).press('Space');
 await group(a.id).getByRole('button',{name:`Gi gruppen ${a.name} nytt navn`,exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('Gruppenavn',{exact:true}).fill('Mitt syntetiske gruppenavn');await dialog.getByRole('button',{name:'Lagre gruppenavn',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(group(a.id)).toContainText('Mitt syntetiske gruppenavn');
 await expect(createdCard).toBeVisible();await expect(editedCard).toBeVisible();
 await page.reload();await expect(toggle(a.id)).toHaveAttribute('aria-expanded','false');await expect(toggle(b.id)).toHaveAttribute('aria-expanded','false');await toggle(a.id).click();await toggle(b.id).click();await expect(group(a.id)).toContainText('Syntetisk prøve i gruppe');await expect(group(b.id)).toContainText(original.name);expect(await order()).toEqual([a.id,hidden.id,b.id,extra.id]);await expect(list.getByRole('listitem')).toHaveCount(2);
 await page.screenshot({path:`.local/health-profile-context/labs-${mobile?'mobile-dark':'desktop-light'}.png`,fullPage:false,animations:'disabled'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.emulateMedia({colorScheme:mobile?'light':'dark'});await expect(page.locator('html')).toHaveClass(mobile?/light/:/dark/);expect(errors).toEqual([]);
});
