import { test, expect } from '@playwright/test';
// Independent synthetic snapshots. Real SQL bounding/ownership is covered by server-insight-list.
test.use({serviceWorkers:'block'});
test('insights load details and versions on demand, paginate and release closed details',async({page,context})=>{
 const id='11111111-1111-4111-8111-111111111111', older='22222222-2222-4222-8222-222222222222';
 const profile={userId:id,displayName:'Syntetisk innsikt',timeZone:'Europe/Oslo',isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};
 const summary={id,date:'2026-10-20',title:'Syntetisk observasjon',text:'Et kort sammendrag.',category:'observation',coverage:1,generatedAt:'2026-10-20T12:00:00Z',version:2,superseded:false,aiGenerated:false};
 const detail={...summary,metrics:Array.from({length:400},(_,i)=>({code:`synthetic_${i}`,label:'Uavhengig syntetisk måling',value:i,unit:'ms',date:'2026-10-20',source:{provider:'demo'}})),sourceRefs:[{provider:'demo'}]};
 const calls:string[]=[];
 await page.route('**/api/**',async route=>{
   const url=new URL(route.request().url()),endpoint=url.pathname.slice(5);calls.push(endpoint);
   let data:unknown={};
   if(endpoint==='session')data={user:{id,email:'synthetic-insight@example.test'},profile,capabilities:{openai:false,garmin:false,frost:false},budget:null};
   else if(endpoint==='insights')data={insights:[url.searchParams.has('cursor')?{...summary,id:older,title:'Eldre syntetisk observasjon'}:summary],nextCursor:url.searchParams.has('cursor')?null:'synthetic-next'};
   else if(endpoint.endsWith('/versions'))data={insights:[{...summary,id:older,superseded:true,version:1}],nextCursor:null};
   else if(endpoint.startsWith('insights/'))data={...detail,id:endpoint.split('/')[1]};
   await route.fulfill({json:{data},headers:{'Cache-Control':'no-store'}});
 });
 await page.goto('/insights');await expect(page.getByRole('heading',{name:'Syntetisk observasjon',exact:true})).toBeVisible();
 expect(calls.some(c=>c.startsWith('insights/'))).toBe(false);
 const cdp=await context.newCDPSession(page);await cdp.send('HeapProfiler.collectGarbage');const before=(await cdp.send('Runtime.getHeapUsage')).usedSize;
 for(let i=0;i<12;i++){await page.getByRole('button',{name:'Åpne vurderingen',exact:true}).click();await expect(page.getByRole('button',{name:'Tidligere vurderinger for datoen',exact:true})).toBeVisible();await page.getByRole('button',{name:'Lukk vurderingen',exact:true}).click();}
 await page.waitForLoadState('networkidle');
 const detailCount=calls.filter(c=>c===`insights/${id}`).length;expect(detailCount).toBeLessThanOrEqual(24);expect(detailCount).toBeGreaterThanOrEqual(12);expect(calls.some(c=>c.endsWith('/versions'))).toBe(false);
 await cdp.send('HeapProfiler.collectGarbage');const after=(await cdp.send('Runtime.getHeapUsage')).usedSize;expect(after-before).toBeLessThan(5*1024*1024);
 await page.getByRole('button',{name:'Åpne vurderingen',exact:true}).click();await page.getByRole('button',{name:'Tidligere vurderinger for datoen',exact:true}).click();await expect(page.getByRole('button',{name:'Syntetisk observasjon (versjon 1)',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Vis eldre vurderinger',exact:true}).click();await expect(page.getByRole('heading',{name:'Eldre syntetisk observasjon',exact:true})).toBeVisible();expect(calls.filter(c=>c==='insights').length).toBeLessThanOrEqual(4);
});
