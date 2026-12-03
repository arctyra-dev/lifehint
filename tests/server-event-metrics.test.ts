import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
import { getDb } from '../src/server/db';
import { getEventMetrics } from '../src/server/event-metrics';

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.port!=='55332'||url.pathname!=='/postgres')throw new Error('Refusing non-LifeHint test database');}
const now=new Date('2026-10-25T10:00:00Z');
let owner='',other='',eventId='';
async function metric(userId:string,date:string,code:string,value:number|null,unit:string,provider='garmin',knownAt='2026-10-25T09:00:00Z',observedAt:string|null=null){
  const db=getDb();
  await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone,known_at,observed_at) values(${userId},${date},${code},${value},${unit},${db.json({provider,knownAt})},${provider},${crypto.randomUUID()},'Europe/Oslo',${knownAt},${observedAt})`;
}
describe.skipIf(!testUrl)('event Garmin measurement owner-scoped database projection',()=>{
  beforeAll(()=>{process.env.DATABASE_URL=testUrl;});
  beforeEach(async()=>{
    owner=crypto.randomUUID();other=crypto.randomUUID();
    for(const id of [owner,other]){await getDb()`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await getDb()`insert into public.profiles(user_id,is_demo) values(${id},true)`;}
    const [event]=await getDb()`insert into public.health_events(user_id,type,title,start_date,end_date) values(${owner},'illness','Independent synthetic measurement event','2026-10-22','2026-10-24') returning id`;
    eventId=String(event.id);
  });
  afterEach(async()=>{await getDb()`delete from auth.users where id in (${owner},${other})`;});
  afterAll(async()=>{await getDb().end();});
  it('uses canonical Garmin values only and retains gaps, real zeros, units and inclusive event boundaries',async()=>{
    await metric(owner,'2026-10-22','stress',14,'score','garmin','2026-10-24T09:00:00Z');
    await metric(owner,'2026-10-22','stress',21,'score');
    await metric(owner,'2026-10-23','stress',99,'score','manual');
    await metric(owner,'2026-10-24','stress',0,'score');
    await metric(owner,'2026-10-21','stress',97,'score');
    await metric(other,'2026-10-23','stress',96,'score');
    await metric(owner,'2026-10-23','hrv_overnight',38,'ms');
    await metric(owner,'2026-10-23','hrv_overnight',95,'score');
    await metric(owner,'2026-10-23','hrv_7day',80,'ms');
    const view=await getEventMetrics(owner,eventId,'Europe/Oslo',{},now);
    expect(view.displayedInterval).toEqual({from:'2026-10-22',to:'2026-10-24'});
    expect(view.series.find(series=>series.code==='stress')?.points).toEqual([{date:'2026-10-22',value:21},{date:'2026-10-23',value:null},{date:'2026-10-24',value:0}]);
    expect(view.series.find(series=>series.code==='hrv_overnight')?.points.map(point=>point.value)).toEqual([null,38,null]);
    expect(view.series.some(series=>series.code==='hrv_7day')).toBe(false);
  });
  it('uses canonical night-to sleep dates without copying a session to the preceding day',async()=>{
    const db=getDb();
    for(const [provider,duration,known] of [['garmin',24000,'2026-10-24T09:00:00Z'],['garmin',25000,'2026-10-25T09:00:00Z'],['sheet',30000,'2026-10-25T09:00:00Z']] as const){
      await db`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,duration_seconds,score,source,source_provider,external_id,local_time_zone,known_at) values(${owner},'2026-10-23','2026-10-22T22:00:00Z','2026-10-23T05:00:00Z',${duration},76,${db.json({provider})},${provider},${crypto.randomUUID()},'Europe/Oslo',${known})`;
    }
    const view=await getEventMetrics(owner,eventId,'Europe/Oslo',{},now);
    expect(view.series.find(series=>series.code==='sleep_duration')).toMatchObject({unit:'s',observedDays:1,points:[{date:'2026-10-22',value:null},{date:'2026-10-23',value:25000},{date:'2026-10-24',value:null}]});
    expect(view.series.find(series=>series.code==='sleep_score')?.points[1].value).toBe(76);
  });
  it('rejects another owner and impossible or out-of-event query ranges',async()=>{
    await expect(getEventMetrics(other,eventId,'Europe/Oslo',{},now)).rejects.toMatchObject({status:404});
    await expect(getEventMetrics(owner,eventId,'Europe/Oslo',{from:'2026-02-30'},now)).rejects.toMatchObject({status:400});
    await expect(getEventMetrics(owner,eventId,'Europe/Oslo',{from:'2026-10-21'},now)).rejects.toMatchObject({status:400});
  });
  it('respects the profile local calendar at midnight and identifies unknown end dates without asserting ongoing illness',async()=>{
    await getDb()`update public.health_events set end_date=null where id=${eventId} and user_id=${owner}`;
    await metric(owner,'2026-10-25','stress',20,'score');
    await metric(owner,'2026-10-26','stress',30,'score');
    const view=await getEventMetrics(owner,eventId,'Pacific/Kiritimati',{},new Date('2026-10-25T11:00:00Z'));
    expect(view.eventInterval.to).toBeNull();expect(view.endUnknown).toBe(true);expect(view.displayedInterval.to).toBe('2026-10-26');
    const west=await getEventMetrics(owner,eventId,'Pacific/Honolulu',{},new Date('2026-10-25T09:00:00Z'));
    expect(west.displayedInterval.to).toBe('2026-10-24');
  });
  it('excludes observations timestamped in the future even when their stored local date falls inside the event',async()=>{
    await metric(owner,'2026-10-23','resting_hr',60,'bpm','garmin','2026-10-25T09:00:00Z','2026-10-26T00:00:00Z');
    const view=await getEventMetrics(owner,eventId,'Europe/Oslo',{},now);
    expect(view.series.find(series=>series.code==='resting_hr')?.observedDays).toBe(0);
  });
  it('retains existing owner-only RLS on measurement and event tables',async()=>{
    await metric(owner,'2026-10-23','stress',20,'score');
    for(const id of [owner,other]){
      const sessionId=crypto.randomUUID();await getDb()`insert into auth.sessions(id,user_id,created_at,updated_at) values(${sessionId},${id},now(),now())`;
      const counts=await getDb().begin(async tx=>{await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:id,session_id:sessionId,role:'authenticated',aal:'aal2'})},true)`;await tx`set local role authenticated`;return tx`select (select count(*)::int from public.daily_metrics where user_id=${owner}) as metrics,(select count(*)::int from public.health_events where id=${eventId}) as events`;});
      expect(counts[0]).toEqual({metrics:id===owner?1:0,events:id===owner?1:0});
    }
  });
});
