import {test,expect,type Page,type Locator} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {assertTestDatabase} from '../scripts/local';
test.use({serviceWorkers:'block',trace:'off',hasTouch:true,actionTimeout:15000});test.setTimeout(120000);
const target=JSON.parse(readFileSync('.local/test-env.json','utf8')) as {databaseUrl:string;apiUrl:string;serviceKey:string};assertTestDatabase(target.databaseUrl);if(new URL(target.apiUrl).port!=='55331')throw Error('Wrong isolated auth');
const db=postgres(target.databaseUrl,{max:1,prepare:false}),admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}),owners:string[]=[],headers={Origin:'http://localhost:3018'};
test.afterAll(async()=>{for(const id of owners)await admin.auth.admin.deleteUser(id);await db.end();});
async function login(page:Page){const email=`program-sort-${crypto.randomUUID()}@synthetic.test`,user=await admin.auth.admin.createUser({email,email_confirm:true});if(user.error||!user.data.user)throw Error('Synthetic owner failed');const id=user.data.user.id;owners.push(id);await db`insert into public.profiles(user_id,is_demo,display_name) values(${id},true,'Syntetisk oppsettsortering')`;const link=await admin.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw Error('Synthetic login failed');expect((await page.request.post('/api/auth/verify',{data:{email,token:link.data.properties.email_otp},headers})).status()).toBe(200);}
async function dragBetween(page:Page,from:Locator,to:Locator,touch:boolean,cancel=false,delta?:number){
 await from.evaluate(node=>{node.scrollIntoView({block:'start',behavior:'instant'});window.scrollBy(0,-80);});const a=(await from.boundingBox())!,b=(await to.boundingBox())!,start={x:a.x+a.width/2,y:a.y+a.height/2},end=delta===undefined?{x:b.x+b.width/2,y:b.y+b.height/2}:{x:start.x,y:start.y+delta};
 if(touch){const cdp=await page.context().newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...start,id:1}]});for(let index=1;index<=8;index++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x+(end.x-start.x)*index/8,y:start.y+(end.y-start.y)*index/8,id:1}]});await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});await cdp.detach();}
 else{await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:12});if(cancel)await page.keyboard.press('Escape');await page.mouse.up();}
}
for(const mobile of [false,true])test(`personal setup order persists and keeps independent controls ${mobile?'mobile touch dark':'desktop pointer light'}`,async({page})=>{
 await page.setViewportSize(mobile?{width:390,height:844}:{width:1365,height:980});await page.emulateMedia({colorScheme:mobile?'dark':'light'});await login(page);
 const errors:string[]=[];page.on('pageerror',failure=>errors.push(failure.message));let mutations=0;page.on('request',request=>{if(request.method()==='PATCH'&&new URL(request.url()).pathname==='/api/workout-programs/order')mutations++;});
 const create=async(name:string)=>{const response=await page.request.post('/api/workout-programs',{data:{name,requestId:crypto.randomUUID()},headers});expect(response.status()).toBe(201);return (await response.json()).data;};
 const a=await create('A – syntetisk oppsett'),hidden=await create('B – syntetisk arkivoppsett'),b=await create('C – syntetisk oppsett'),c=await create('D – syntetisk oppsett');
 expect((await page.request.patch(`/api/workout-programs/${hidden.id}`,{data:{archived:true,expectedRevision:hidden.revision,requestId:crypto.randomUUID()},headers})).status()).toBe(200);
 const read=async()=>((await(await page.request.get('/api/workout-programs')).json()).data.programs as {id:string}[]).map(item=>item.id);
 await page.goto('/training');const main=page.locator('main#main'),list=main.getByRole('list',{name:'Treningsoppsett i rekkefølge',exact:true}),items=list.locator(':scope > [role="listitem"]'),order=()=>items.evaluateAll(nodes=>nodes.map(node=>(node as HTMLElement).dataset.programId));
 const group=(id:string)=>list.locator(`[data-program-id="${id}"]`),grip=(program:{id:string;name:string})=>group(program.id).getByRole('button',{name:`Flytt oppsett ${program.name}`,exact:true});
 await expect(items).toHaveCount(3);expect(await read()).toEqual([a.id,hidden.id,b.id,c.id]);await expect(grip(a)).toHaveText('');
 // Keep all programs collapsed: using a grip must never toggle its header.
 for(const program of [a,b,c])await expect(group(program.id).getByRole('button',{name:`Vis økter i ${program.name}`,exact:true})).toHaveAttribute('aria-expanded','false');
 await grip(a).focus();await grip(a).press('ArrowDown');await expect.poll(read).toEqual([b.id,hidden.id,a.id,c.id]);await expect(grip(a)).toBeFocused();await expect(group(a.id).getByRole('button',{name:`Vis økter i ${a.name}`,exact:true})).toHaveAttribute('aria-expanded','false');
 await grip(a).press('ArrowUp');await expect.poll(read).toEqual([a.id,hidden.id,b.id,c.id]);
 const before=mutations;await dragBetween(page,grip(a),grip(a),mobile,false,8);expect(mutations).toBe(before);await dragBetween(page,grip(a),grip(b),mobile,true);expect(mutations).toBe(before);expect(await read()).toEqual([a.id,hidden.id,b.id,c.id]);
 let release!:()=>void,started=false;const gate=new Promise<void>(resolve=>release=resolve);await page.route('**/api/workout-programs/order',async route=>{started=true;await gate;await route.continue();});
 try{await dragBetween(page,grip(a),grip(b),mobile);await expect.poll(()=>started).toBe(true);await expect(grip(a)).toBeDisabled();expect(await order()).toEqual([b.id,a.id,c.id]);}finally{release();}
 await expect.poll(read).toEqual([b.id,hidden.id,a.id,c.id]);await expect(grip(a)).toBeEnabled();await expect(grip(a)).toBeFocused();await page.unroute('**/api/workout-programs/order');
 await page.reload();await expect.poll(order).toEqual([b.id,a.id,c.id]);
 const sidebar=page.getByRole('list',{name:'Treningshierarki',exact:true});if(mobile)await page.getByRole('button',{name:'Åpne treningsmeny',exact:true}).click();
 expect(await sidebar.getByRole('link').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')).filter(href=>href?.startsWith('/training/programs/')))).toEqual([b.id,hidden.id,a.id,c.id].map(id=>`/training/programs/${id}`));if(mobile)await page.keyboard.press('Escape');
 for(const program of [b,a,c])await expect(group(program.id).getByRole('button',{name:`Vis økter i ${program.name}`,exact:true})).toHaveAttribute('aria-expanded','false');
 const attempts:object[]=[];await page.route('**/api/workout-programs/order',async route=>{attempts.push(route.request().postDataJSON());if(attempts.length===1){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'SYNTHETIC',message:'Syntetisk sorteringsfeil'}})});return;}await route.continue();});
 await grip(c).press('Home');await expect(main).toContainText('Syntetisk sorteringsfeil');expect(await order()).toEqual([b.id,a.id,c.id]);await main.getByRole('button',{name:'Prøv igjen',exact:true}).click();await expect.poll(read).toEqual([c.id,hidden.id,b.id,a.id]);expect(attempts).toHaveLength(2);expect(attempts[1]).toEqual(attempts[0]);await page.unroute('**/api/workout-programs/order');
 // An independent newer order must win over this page's stale expected order.
 const current=await read(),newer=[b.id,hidden.id,c.id,a.id];expect((await page.request.patch('/api/workout-programs/order',{data:{programIds:newer,expectedOrder:current,requestId:crypto.randomUUID()},headers})).status()).toBe(200);
 await grip(a).press('Home');await expect(main).toContainText('endret');await expect.poll(order).toEqual([b.id,c.id,a.id]);expect(await read()).toEqual(newer);await main.getByRole('button',{name:'Prøv igjen',exact:true}).click();await expect(grip(a)).toBeEnabled();
 const fresh=await create('AA – syntetisk nytt oppsett');await page.reload();await expect.poll(order).toEqual([b.id,c.id,a.id,fresh.id]);
 await main.getByRole('button',{name:'Arkiverte',exact:true}).click();await expect(items).toHaveCount(1);await expect(main.getByRole('button',{name:/^Flytt oppsett /})).toHaveCount(0);await main.getByRole('button',{name:'Aktive',exact:true}).click();await expect(items).toHaveCount(4);
 await grip(a).scrollIntoViewIfNeeded();await page.screenshot({path:`.local/training-program-order/${mobile?'mobile-dark':'desktop-light'}.png`,fullPage:false,animations:'disabled'});await page.emulateMedia({colorScheme:mobile?'light':'dark'});await expect(page.locator('html')).toHaveClass(mobile?/light/:/dark/);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
 await page.goto(`/training/programs/${a.id}`);await expect(main.getByRole('button',{name:/^Flytt oppsett /})).toHaveCount(0);
});

test('program sorting requires authentication and never caches',async({request})=>{const response=await request.patch('/api/workout-programs/order',{data:{programIds:[],expectedOrder:[],requestId:crypto.randomUUID()},headers});expect(response.status()).toBe(401);expect(response.headers()['cache-control']).toContain('no-store');});

test('expanded tall programs auto-scroll and an uncertain retry survives a header refresh',async({page})=>{
 await page.setViewportSize({width:1365,height:980});await login(page);
 const post=async(path:string,data:object)=>{const response=await page.request.post(`/api/${path}`,{data:{...data,requestId:crypto.randomUUID()},headers});expect(response.ok()).toBe(true);return (await response.json()).data;};
 const a=await post('workout-programs',{name:'A – syntetisk langt oppsett'}),b=await post('workout-programs',{name:'B – syntetisk kort oppsett'});
 for(let index=0;index<8;index++)await post('workout-templates',{name:`Syntetisk økt ${index+1}`,programId:a.id,exercises:[1,2,3,4].map(number=>({name:`Syntetisk øvelse ${number}`,sets:3,repetitions:8,weightKg:12}))});
 await page.goto('/training');const main=page.locator('main#main'),list=main.getByRole('list',{name:'Treningsoppsett i rekkefølge',exact:true}),items=list.locator(':scope > [role="listitem"]'),group=(id:string)=>list.locator(`[data-program-id="${id}"]`),grip=group(a.id).getByRole('button',{name:`Flytt oppsett ${a.name}`,exact:true});
 await group(a.id).getByRole('button',{name:`Vis økter i ${a.name}`,exact:true}).click();await group(b.id).getByRole('button',{name:`Vis økter i ${b.name}`,exact:true}).click();await expect(grip).toBeVisible();await grip.evaluate(node=>{node.scrollIntoView({block:'start',behavior:'instant'});window.scrollBy(0,-80);});const start=(await grip.boundingBox())!;await page.mouse.move(start.x+start.width/2,start.y+start.height/2);await page.mouse.down();
 try{await page.mouse.move(start.x+start.width/2,960,{steps:12});await expect(group(b.id)).toHaveAttribute('data-drop-after','true',{timeout:15000});}finally{await page.mouse.up();}
 await expect.poll(()=>items.evaluateAll(nodes=>nodes.map(node=>(node as HTMLElement).dataset.programId))).toEqual([b.id,a.id]);await expect(grip).toBeEnabled();await expect(group(a.id).getByRole('button',{name:`Skjul økter i ${a.name}`,exact:true})).toHaveAttribute('aria-expanded','true');
 const attempts:object[]=[];await page.route('**/api/workout-programs/order',async route=>{attempts.push(route.request().postDataJSON());if(attempts.length===1){expect((await route.fetch()).status()).toBe(200);await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'SYNTHETIC',message:'Syntetisk tapt sorteringssvar'}})});return;}await route.continue();});
 await grip.press('Home');await expect(main).toContainText('Syntetisk tapt sorteringssvar');
 await group(a.id).getByRole('button',{name:'Endre navn',exact:true}).click();const rename=page.getByRole('dialog',{name:'Endre navn på oppsett',exact:true});await rename.getByLabel('Navn på oppsett').fill('Z – syntetisk omdøpt oppsett');await rename.getByRole('button',{name:'Lagre navn',exact:true}).click();await expect(rename).toHaveCount(0);
 await expect.poll(()=>items.evaluateAll(nodes=>nodes.map(node=>(node as HTMLElement).dataset.programId))).toEqual([a.id,b.id]);await main.getByRole('button',{name:'Prøv igjen',exact:true}).click();await expect(main.getByText('Syntetisk tapt sorteringssvar',{exact:true})).toHaveCount(0);expect(attempts).toHaveLength(2);expect(attempts[1]).toEqual(attempts[0]);
});
