import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
import { getDb } from '../src/server/db';
import { createHealthEventWithInsights } from '../src/server/event-jobs';

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.port!=='55332'||url.pathname!=='/postgres')throw new Error('Refusing non-LifeHint test database');}
let owner='',other='';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Oslo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const input={type:'illness' as const,title:'Syntetisk episode',startDate:'2026-01-01',notes:'Uavhengig syntetisk test',symptoms:[]};
async function snapshot(userId:string,date:string){const [row]=await getDb()`insert into public.insight_snapshots(user_id,date,data,input_version) values(${userId},${date},'{}',${crypto.randomUUID()}) returning id`;return row.id as string;}

describe.skipIf(!testUrl)('event context invalidation and scheduling',()=>{
  beforeAll(()=>{process.env.DATABASE_URL=testUrl;});
  beforeEach(async()=>{owner=crypto.randomUUID();other=crypto.randomUUID();const db=getDb();for(const id of [owner,other]){await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;}});
  afterEach(async()=>{const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${owner},${other})`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id in (${owner},${other})`;});
  afterAll(async()=>{await getDb().end();});

  it('invalidates owned overlapping historical contexts and immediately queues today for an active episode',async()=>{
    const owned=[await snapshot(owner,'2026-03-01'),await snapshot(owner,'2026-10-20')];const before=await snapshot(owner,'2025-12-20'),foreign=await snapshot(other,'2026-10-20');
    const event=await createHealthEventWithInsights(owner,input);expect(event.title).toBe(input.title);
    const db=getDb();const changed=await db`select superseded from public.insight_snapshots where user_id=${owner} and id in (${owned[0]},${owned[1]})`;expect(changed.every(row=>row.superseded)).toBe(true);
    const unchanged=await db`select superseded from public.insight_snapshots where id in (${before},${foreign})`;expect(unchanged.every(row=>!row.superseded)).toBe(true);
    const jobs=await db`select payload from private.jobs where user_id=${owner} and kind='insights'`;const dates=jobs.map(job=>job.payload.date);
    expect(dates).toContain('2026-01-01');expect(dates).toContain('2026-03-01');expect(dates).toContain('2026-10-20');expect(dates).toContain(today());expect(new Set(dates).size).toBe(dates.length);
    expect(await db`select id from private.jobs where user_id=${other}`).toHaveLength(0);
  });
  it('queues today even without prior data or snapshots and coalesces concurrent events',async()=>{
    await Promise.all([createHealthEventWithInsights(owner,{...input,startDate:today()}),createHealthEventWithInsights(owner,{...input,startDate:today(),title:'Annen syntetisk episode'})]);
    const db=getDb();expect(await db`select id from public.health_events where user_id=${owner}`).toHaveLength(2);
    const jobs=await db`select payload from private.jobs where user_id=${owner} and kind='insights'`;expect(jobs.map(job=>job.payload.date)).toEqual([today()]);
  });
  it('preserves snapshots outside a closed event plus 42 days while scheduling the tail of its context',async()=>{
    const inside=await snapshot(owner,'2026-08-20'),tail=await snapshot(owner,'2026-09-13'),outside=await snapshot(owner,'2026-09-20');
    await createHealthEventWithInsights(owner,{...input,startDate:'2026-08-01',endDate:'2026-08-03'});
    const db=getDb();const affected=await db`select superseded from public.insight_snapshots where user_id=${owner} and id in (${inside},${tail})`;expect(affected.every(row=>row.superseded)).toBe(true);
    const [untouched]=await db`select superseded from public.insight_snapshots where user_id=${owner} and id=${outside}`;expect(untouched.superseded).toBe(false);
    const jobs=await db`select payload from private.jobs where user_id=${owner}`;expect(jobs.some(job=>job.payload.date==='2026-09-13')).toBe(true);expect(jobs.some(job=>job.payload.date===today())).toBe(false);
  });
  it('uses existing context dates instead of iterating every day since an ancient onset',async()=>{
    await snapshot(owner,'2026-10-20');await createHealthEventWithInsights(owner,{...input,startDate:'0001-01-01'});
    const jobs=await getDb()`select payload from private.jobs where user_id=${owner}`;expect(jobs.length).toBeLessThanOrEqual(3);expect(jobs.some(job=>job.payload.date===today())).toBe(true);
  });
  it('rolls back invalid intervals before creating an event or jobs',async()=>{
    await expect(createHealthEventWithInsights(owner,{...input,endDate:'2025-12-31'})).rejects.toMatchObject({status:400});
    await expect(createHealthEventWithInsights(owner,{...input,endDate:'2026-02-30'})).rejects.toMatchObject({status:400});
    expect(await getDb()`select id from public.health_events where user_id=${owner}`).toHaveLength(0);expect(await getDb()`select id from private.jobs where user_id=${owner}`).toHaveLength(0);
  });
});
