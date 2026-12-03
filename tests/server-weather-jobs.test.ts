import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
import { getDb } from '../src/server/db';
import { createStayWithWeatherJobs,enqueueWeatherSync,stayWeatherDates } from '../src/server/weather-jobs';

const now=new Date('2026-10-23T12:00:00Z');
describe('weather stay calendar candidates',()=>{
  it('includes arrival and following morning across both Norwegian DST transitions',()=>{
    expect(stayWeatherDates('2026-03-28T22:00:00+01:00','2026-03-29T08:00:00+02:00','Europe/Oslo')).toEqual(['2026-03-28','2026-03-29']);
    expect(stayWeatherDates('2026-10-24T22:00:00+02:00','2026-10-25T08:00:00+01:00','Europe/Oslo')).toEqual(['2026-10-24','2026-10-25']);
    expect(stayWeatherDates('2026-10-01T22:30:00Z','2026-10-02T06:00:00Z','Europe/Oslo')).toEqual(['2026-10-02']);
  });
  it('accepts 366 inclusive local dates and rejects larger or invalid ranges',()=>{
    expect(stayWeatherDates('2026-01-01T00:00:00+01:00','2027-01-01T00:00:00+01:00','Europe/Oslo')).toHaveLength(366);
    expect(()=>stayWeatherDates('2026-01-01T00:00:00+01:00','2027-01-02T00:00:00+01:00','Europe/Oslo')).toThrow('høyst 366');
    expect(()=>stayWeatherDates('2026-10-02T00:00:00Z','2026-10-01T00:00:00Z','Europe/Oslo')).toThrow('Ugyldig tidsrom');
  });
});

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.port!=='55332'||url.pathname!=='/postgres')throw new Error('Refusing non-LifeHint test database');}
let owner='',other='',demo='';
const stayInput=(placeId:string)=>({placeId,startAt:'2026-03-28T22:00:00+01:00',endAt:'2026-03-29T08:00:00+02:00',kind:'night' as const,confirmed:true});
async function place(userId:string,coordinates=true){const db=getDb();const [row]=await db`insert into public.places(user_id,name,time_zone,latitude,longitude) values(${userId},'Syntetisk værsted','Europe/Oslo',${coordinates?0:null},${coordinates?0:null}) returning id`;const data={name:'Syntetisk værsted',timeZone:'Europe/Oslo',latitude:coordinates?0:null,longitude:coordinates?0:null};const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${row.id},1,${db.json(data)}) returning id`;return {id:String(row.id),versionId:String(version.id)};}

describe.skipIf(!testUrl)('owned durable weather scheduling',()=>{
  beforeAll(()=>{process.env.DATABASE_URL=testUrl;});
  beforeEach(async()=>{owner=crypto.randomUUID();other=crypto.randomUUID();demo=crypto.randomUUID();const db=getDb();for(const id of [owner,other,demo]){await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${id},${id===demo})`;}});
  afterEach(async()=>{const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${owner},${other},${demo})`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id in (${owner},${other},${demo})`;});
  afterAll(async()=>{await getDb().end();});

  it('atomically stores a frozen confirmed stay and queues arrival plus next-morning dates',async()=>{
    const location=await place(owner);const stay=await createStayWithWeatherJobs(owner,stayInput(location.id),now);
    const db=getDb();const [stored]=await db`select place_version_id from public.stays where user_id=${owner} and id=${stay.id}`;expect(stored.place_version_id).toBe(location.versionId);
    const jobs=await db`select kind,payload,account_generation from private.jobs where user_id=${owner} order by payload->>'date'`;
    expect(jobs.map(j=>j.payload.date)).toEqual(['2026-03-28','2026-03-29']);expect(jobs.every(j=>j.kind==='sync_weather'&&j.account_generation===1)).toBe(true);
    await db`update public.places set version=2,latitude=null,longitude=null where user_id=${owner} and id=${location.id}`;
    await db`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${location.id},2,'{"timeZone":"Europe/Oslo","latitude":null,"longitude":null}')`;
    await db`update private.jobs set status='succeeded',payload='{}' where user_id=${owner}`;
    await enqueueWeatherSync(owner,now);
    const backfill=await db`select payload from private.jobs where user_id=${owner} and status='queued' and payload->>'date'<'2026-10-23'`;
    expect(backfill.map(j=>j.payload.date).sort()).toEqual(['2026-03-28','2026-03-29']);
  });
  it('isolates both owners and rejects another owner place before persisting anything',async()=>{
    const foreign=await place(other);
    await expect(createStayWithWeatherJobs(owner,stayInput(foreign.id),now)).rejects.toMatchObject({status:400,code:'INVALID_PLACE'});
    expect(await getDb()`select id from public.stays where user_id=${owner}`).toHaveLength(0);
    expect(await getDb()`select id from private.jobs where user_id=${owner}`).toHaveLength(0);
    await createStayWithWeatherJobs(other,stayInput(foreign.id),now);
    const ownCurrent=await enqueueWeatherSync(owner,now);const foreignCurrent=await enqueueWeatherSync(other,now);expect(ownCurrent.id).not.toBe(foreignCurrent.id);
    const ownJobs=await getDb()`select payload from private.jobs where user_id=${owner}`;expect(ownJobs.map(j=>j.payload.date)).toEqual(['2026-10-23']);
  });
  it('skips unconfirmed, open, future, missing-coordinate and demo historical provider work',async()=>{
    const known=await place(owner),unknown=await place(owner,false),demoPlace=await place(demo);
    await createStayWithWeatherJobs(owner,{...stayInput(known.id),confirmed:false},now);
    await createStayWithWeatherJobs(owner,{...stayInput(known.id),endAt:null},now);
    await createStayWithWeatherJobs(owner,{...stayInput(known.id),startAt:'2027-03-28T20:00:00Z',endAt:'2027-03-29T06:00:00Z'},now);
    await createStayWithWeatherJobs(owner,stayInput(unknown.id),now);
    await createStayWithWeatherJobs(demo,stayInput(demoPlace.id),now);
    await getDb()`update public.places set version=2,latitude=0,longitude=0 where user_id=${owner} and id=${unknown.id}`;
    await getDb()`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${unknown.id},2,'{"timeZone":"Europe/Oslo","latitude":0,"longitude":0}')`;
    expect(await getDb()`select id from private.jobs where user_id in (${owner},${demo})`).toHaveLength(0);
    await enqueueWeatherSync(owner,now);expect(await getDb()`select id from private.jobs where user_id=${owner}`).toHaveLength(1);
    await expect(enqueueWeatherSync(demo,now)).rejects.toMatchObject({code:'DEMO_PROVIDER_BLOCKED'});
  });
  it('coalesces pending dates concurrently but retries missing history after completion or generation change',async()=>{
    const location=await place(owner);await createStayWithWeatherJobs(owner,stayInput(location.id),now);
    const [first,repeat]=await Promise.all([enqueueWeatherSync(owner,now),enqueueWeatherSync(owner,now)]);expect(repeat.id).toBe(first.id);
    expect(await getDb()`select id from private.jobs where user_id=${owner}`).toHaveLength(3);
    await getDb()`update private.jobs set status='succeeded',payload='{}' where user_id=${owner}`;
    const refreshed=await enqueueWeatherSync(owner,now);expect(refreshed.id).not.toBe(first.id);
    expect(await getDb()`select id from private.jobs where user_id=${owner} and status='queued'`).toHaveLength(3);
    await getDb()`update public.profiles set account_generation=account_generation+1 where user_id=${owner}`;
    const newGeneration=await enqueueWeatherSync(owner,now);expect(newGeneration.id).not.toBe(refreshed.id);
    const current=await getDb()`select account_generation from private.jobs where user_id=${owner} and id=${newGeneration.id}`;expect(current[0].account_generation).toBe(2);
  });
  it('skips fresh observed frozen-version coverage and refreshes stale or missing-kind coverage',async()=>{
    const location=await place(owner);await createStayWithWeatherJobs(owner,{placeId:location.id,startAt:'2026-10-10T00:00:00+02:00',endAt:'2026-10-10T23:00:00+02:00',kind:'day',confirmed:true},now);
    const db=getDb();await db`update private.jobs set status='succeeded',payload='{}' where user_id=${owner}`;
    await db`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version,known_at) values(${owner},'2026-10-10',${location.versionId},'{"type":"observed","source":"frost","kind":"day"}','synthetic-fresh',${now.toISOString()})`;
    await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) select ${owner},${location.id},${location.versionId},'2026-10-10T00:00:00+02:00'::timestamptz,'2026-10-10T23:00:00+02:00'::timestamptz,'day',true from generate_series(1,367)`;
    await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${location.id},${location.versionId},'2026-10-09T00:00:00+02:00','2026-10-09T23:00:00+02:00','day',true)`;
    await enqueueWeatherSync(owner,now);expect(await db`select id from private.jobs where user_id=${owner} and status='queued' and payload->>'date'='2026-10-10'`).toHaveLength(0);
    expect(await db`select id from private.jobs where user_id=${owner} and status='queued' and payload->>'date'='2026-10-09'`).toHaveLength(1);
    await db`update public.stays set kind='both' where user_id=${owner}`;
    await enqueueWeatherSync(owner,now);expect(await db`select id from private.jobs where user_id=${owner} and status='queued' and payload->>'date'='2026-10-10'`).toHaveLength(1);
    await db`update private.jobs set status='succeeded',payload='{}' where user_id=${owner} and payload->>'date'='2026-10-10'`;
    await db`update public.stays set kind='day' where user_id=${owner}`;
    await db`update public.weather_snapshots set known_at=${new Date(now.getTime()-2*86400000).toISOString()} where user_id=${owner}`;
    await enqueueWeatherSync(owner,now);expect(await db`select id from private.jobs where user_id=${owner} and status='queued' and payload->>'date'='2026-10-10'`).toHaveLength(1);
  });
  it('rejects oversized stay creation atomically and bounds old historical batches to 366 dates total',async()=>{
    const location=await place(owner);await expect(createStayWithWeatherJobs(owner,{...stayInput(location.id),startAt:'2025-01-01T00:00:00+01:00',endAt:'2026-01-02T00:00:00+01:00'},now)).rejects.toMatchObject({status:400,code:'STAY_TOO_LONG'});
    expect(await getDb()`select id from public.stays where user_id=${owner}`).toHaveLength(0);expect(await getDb()`select id from private.jobs where user_id=${owner}`).toHaveLength(0);
    await getDb()`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${location.id},${location.versionId},'2025-01-01T00:00:00+01:00','2026-01-01T00:00:00+01:00','both',true)`;
    await enqueueWeatherSync(owner,now);
    const jobs=await getDb()`select payload from private.jobs where user_id=${owner}`;expect(jobs).toHaveLength(366);expect(new Set(jobs.map(j=>j.payload.date)).size).toBe(366);expect(jobs.some(j=>j.payload.date==='2025-12-31')).toBe(true);
  });
  it('refreshes confirmed place context without provider coordinates or weather data, including demo evidence',async()=>{
    const db=getDb();const location=await place(demo,false);
    await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone) values(${demo},'2026-10-10','synthetic_context_outcome',3,'score','{"provider":"demo"}','demo',${crypto.randomUUID()},'Europe/Oslo')`;
    const [owned]=await db`insert into public.insight_snapshots(user_id,date,data,input_version) values(${demo},'2026-10-20','{"contextInputs":[]}','synthetic-before-stay') returning id`;
    const [foreign]=await db`insert into public.insight_snapshots(user_id,date,data,input_version) values(${other},'2026-10-20','{}','synthetic-foreign-stay') returning id`;
    await createStayWithWeatherJobs(demo,{placeId:location.id,startAt:'2026-10-10T00:00:00+02:00',endAt:'2026-10-11T00:00:00+02:00',kind:'day',confirmed:true},now);
    const [changed]=await db`select superseded,data from public.insight_snapshots where user_id=${demo} and id=${owned.id}`;expect(changed.superseded).toBe(true);expect(changed.data).toEqual({contextInputs:[]});
    const [untouched]=await db`select superseded from public.insight_snapshots where user_id=${other} and id=${foreign.id}`;expect(untouched.superseded).toBe(false);
    const jobs=await db`select kind,payload from private.jobs where user_id=${demo} order by payload->>'date'`;expect(jobs.map(job=>[job.kind,job.payload.date])).toEqual([['insights','2026-10-10'],['insights','2026-10-20']]);
    expect(await db`select id from public.weather_snapshots where user_id=${demo}`).toHaveLength(0);
    await createStayWithWeatherJobs(demo,{placeId:location.id,startAt:'2026-10-10T00:00:00+02:00',endAt:'2026-10-11T00:00:00+02:00',kind:'day',confirmed:true},now);
    expect(await db`select id from private.jobs where user_id=${demo} and kind='insights'`).toHaveLength(2);
  });
  it('does not refresh generic context for partial, unconfirmed or explicitly overridden stay dates',async()=>{
    const db=getDb();const location=await place(demo,false);
    await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone) values(${demo},'2026-10-10','synthetic_context_outcome',3,'score','{"provider":"demo"}','demo',${crypto.randomUUID()},'Europe/Oslo')`;
    const [snapshot]=await db`insert into public.insight_snapshots(user_id,date,data,input_version) values(${demo},'2026-10-20','{}','synthetic-context-unchanged') returning id`;
    await createStayWithWeatherJobs(demo,{placeId:location.id,startAt:'2026-10-10T18:00:00+02:00',endAt:'2026-10-10T23:00:00+02:00',kind:'day',confirmed:true},now);
    await createStayWithWeatherJobs(demo,{placeId:location.id,startAt:'2026-10-10T00:00:00+02:00',endAt:'2026-10-11T00:00:00+02:00',kind:'day',confirmed:false},now);
    await db`insert into public.daily_entries(user_id,date,kind,place_id,place_version_id) values(${demo},'2026-10-10','day',${location.id},${location.versionId})`;
    await createStayWithWeatherJobs(demo,{placeId:location.id,startAt:'2026-10-10T00:00:00+02:00',endAt:'2026-10-11T00:00:00+02:00',kind:'day',confirmed:true},now);
    expect(await db`select id from private.jobs where user_id=${demo}`).toHaveLength(0);
    const [unchanged]=await db`select superseded from public.insight_snapshots where user_id=${demo} and id=${snapshot.id}`;expect(unchanged.superseded).toBe(false);
  });
  it('refreshes a covered measured night from sleep-only evidence without needing a weather result',async()=>{
    const db=getDb();const location=await place(demo,false);
    await db`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,duration_seconds,source,source_provider,external_id,local_time_zone,known_at) values(${demo},'2026-03-29','2026-03-28T22:00:00+01:00','2026-03-29T08:00:00+02:00',32400,'{"provider":"demo"}','demo',${crypto.randomUUID()},'Europe/Oslo','2026-03-29T10:00:00Z')`;
    await createStayWithWeatherJobs(demo,stayInput(location.id),now);
    const jobs=await db`select kind,payload from private.jobs where user_id=${demo}`;expect(jobs.map(job=>[job.kind,job.payload.date])).toEqual([['insights','2026-03-29']]);
  });
});
