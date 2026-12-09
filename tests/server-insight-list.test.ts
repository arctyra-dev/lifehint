import { afterAll,beforeAll,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
const sessionState=vi.hoisted(()=>({userId:'',denied:false}));
vi.mock('../src/server/auth',()=>({requireSession:async()=>{if(sessionState.denied)throw new HttpError(401,'UNAUTHENTICATED','Logg inn.');return {user:{id:sessionState.userId},profile:{timeZone:'Europe/Oslo'}};}}));
import { HttpError } from '../src/server/validation';
import { handleApi } from '../src/server/api';
import { getDb } from '../src/server/db';
import { getInsights,getInsight,getInsightVersions,getDashboard } from '../src/server/repository';
const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.port!=='55332'||url.pathname!=='/postgres')throw new Error('Refusing non-LifeHint test database');}
const owner=crypto.randomUUID(),other=crypto.randomUUID();let historical='';
describe.skipIf(!testUrl)('bounded synthetic insight history',()=>{
 beforeAll(async()=>{process.env.DATABASE_URL=testUrl;const db=getDb();for(const id of [owner,other]){await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;}await db`insert into public.insight_snapshots(user_id,date,data,input_version,version,superseded) select ${owner},'2026-10-20',jsonb_build_object('title','Synthetic','text',repeat('x',10000),'category','observation','coverage',1,'aiGenerated',false,'inputs',repeat('history',10000)),'synthetic',n,n<=200 from generate_series(1,260) n`;const [old]=await db`select id from public.insight_snapshots where user_id=${owner} and superseded limit 1`;historical=old.id;});
 afterAll(async()=>{if(testUrl){await getDb()`delete from auth.users where id in (${owner},${other})`;await getDb().end();}});
 it('returns current summaries with stable bounded cursor pages',async()=>{const ids:string[]=[];let cursor:string|undefined;do{const page=await getInsights(owner,'2026-01-01','2026-12-31',{cursor});expect(page.insights.length).toBeLessThanOrEqual(20);expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(256*1024);for(const item of page.insights){expect(item.superseded).toBe(false);expect(item).not.toHaveProperty('inputs');expect(item.text.length).toBeLessThanOrEqual(1000);ids.push(item.id);}cursor=page.nextCursor??undefined;}while(cursor);expect(ids).toHaveLength(60);expect(new Set(ids).size).toBe(60);});
 it('projects archived calculation inputs out of detail and dashboard without changing stored evidence',async()=>{
  const db=getDb();
  await db`update public.insight_snapshots set data=data||jsonb_build_object('contextInputs',repeat('synthetic-context',30000),'metrics','[]'::jsonb,'sourceRefs','[]'::jsonb) where user_id=${owner}`;
  const detail=await getInsight(owner,historical);
  const dashboard=await getDashboard({userId:owner,displayName:'Synthetic',timeZone:'Europe/Oslo',isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false},'2026-10-20');
  for(const insight of [detail,dashboard.insight]){expect(insight).not.toHaveProperty('inputs');expect(insight).not.toHaveProperty('contextInputs');expect(insight).toHaveProperty('metrics',[]);expect(insight).toHaveProperty('sourceRefs',[]);expect(Buffer.byteLength(JSON.stringify(insight))).toBeLessThan(256*1024);}
  expect(Buffer.byteLength(JSON.stringify(dashboard))).toBeLessThan(256*1024);
  const [stored]=await db`select length(data->>'inputs') as input_size,length(data->>'contextInputs') as context_size from public.insight_snapshots where user_id=${owner} and id=${historical}`;
  expect(stored.input_size).toBe(70000);expect(stored.context_size).toBe(510000);
 });
 it('loads historical detail lazily and isolates owners',async()=>{expect((await getInsight(owner,historical)).superseded).toBe(true);await expect(getInsight(other,historical)).rejects.toMatchObject({status:404});await expect(getInsightVersions(other,historical)).rejects.toMatchObject({status:404});const versions=await getInsightVersions(owner,historical,{limit:50});expect(versions.insights).toHaveLength(50);expect(versions.nextCursor).toBeTruthy();expect(Buffer.byteLength(JSON.stringify(versions))).toBeLessThan(256*1024);expect((await getInsights(other,'2026-01-01','2026-12-31')).insights).toEqual([]);});
 it('enforces authentication and owner lookup on detail API routes',async()=>{
   const read=(suffix='')=>handleApi(new Request('https://localhost:3008/api/insights/'+historical+suffix),['insights',historical,...(suffix?['versions']:[])]);
   sessionState.denied=true;expect((await read()).status).toBe(401);
   sessionState.denied=false;sessionState.userId=other;expect((await read()).status).toBe(404);expect((await read('/versions')).status).toBe(404);
   sessionState.userId=owner;const response=await read();expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toContain('no-store');expect((await response.json()).data.id).toBe(historical);
 });
 it('rejects malformed cursors and excessive page sizes',async()=>{await expect(getInsights(owner,'2026-01-01','2026-12-31',{cursor:'bad'})).rejects.toMatchObject({status:400});await expect(getInsights(owner,'2026-01-01','2026-12-31',{limit:51})).rejects.toMatchObject({status:400});});
 it('pairs the previous day, Garmin night and same-date energy within the authenticated owner', async () => {
   const db = getDb();
   const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(new Date());
   await db`insert into public.daily_entries(user_id,date,kind,energy,factors) values
     (${owner},${day}::date-2,'day',null,'[{"code":"alcohol","value":true}]'::jsonb),
     (${owner},${day}::date-1,'day',3,'[]'::jsonb),
     (${other},${day}::date-2,'day',null,'[{"code":"alcohol","value":false}]'::jsonb)`;
   await db`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,duration_seconds,source,source_provider,external_id,local_time_zone)
     values (${owner},${day}::date-1,now()-interval '2 days',now()-interval '1 day',25200,'{"provider":"garmin"}','garmin','synthetic-evening-sleep','Europe/Oslo')`;
   await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone)
     values (${owner},${day}::date-1,'hrv_overnight',45,'ms','{"provider":"garmin"}','garmin','synthetic-evening-hrv','Europe/Oslo')`;
   const read = () => handleApi(new Request(`https://localhost:3008/api/insight-patterns?userId=${owner}`), ['insight-patterns']);
   sessionState.denied = true;
   expect((await read()).status).toBe(401);
   sessionState.denied = false;
   sessionState.userId = other;
   expect((await (await read()).json()).data.alcohol).toMatchObject({ withHrv: 0, withoutHrv: 0 });
   sessionState.userId = owner;
   const response = await read();
   expect(response.status).toBe(200);
   expect(response.headers.get('cache-control')).toContain('no-store');
   const { data } = await response.json();
   expect(data.form).toMatchObject({ sleepPairs: 1, hrvPairs: 1 });
   expect(data.alcohol).toMatchObject({ withHrv: 1, withoutHrv: 0, withFullChain: 1, hrv: null });
 });
});
