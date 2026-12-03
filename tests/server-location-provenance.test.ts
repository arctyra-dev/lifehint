import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getDb } from "../src/server/db";
import { getDay, saveEntry } from "../src/server/repository";
import { assertTestDatabase } from "../scripts/local";

const url = process.env.LIFEHINT_TEST_DATABASE_URL;
if (url) assertTestDatabase(url);
const userId = crypto.randomUUID();
beforeAll(async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  await getDb()`insert into auth.users(id,aud,role,email) values(${userId},'authenticated','authenticated',${userId+'@synthetic.test'})`;
  await getDb()`insert into public.profiles(user_id,is_demo) values(${userId},true)`;
});
afterAll(async () => { if (!url) return; await getDb()`delete from auth.users where id=${userId}`; await getDb().end(); });
describe.skipIf(!url)("historical location and journal provenance", () => {
  it("reads partial daytime stays, retains explicit places, and filters revoked or changed summary segments",async()=>{
    const db=getDb(),date='2026-09-12',segments=[];
    for(const [name,start,end] of [['A','2026-09-12T00:00:00Z','2026-09-12T12:00:00Z'],['B','2026-09-12T12:00:00Z','2026-09-12T22:00:00Z']]){
      const [place]=await db`insert into public.places(user_id,name,time_zone) values(${userId},${`Synthetic ${name}`},'Europe/Oslo') returning id`;
      const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${place.id},1,'{"timeZone":"Europe/Oslo"}') returning id`;
      const [stay]=await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${userId},${place.id},${version.id},${start},${end},'day',true) returning id`;
      segments.push({placeVersionId:version.id,stayId:stay.id,placeName:name,timeWindow:{startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString()},measured:{sampleCount:1},forecast:null});
      if(name==='A')await db`insert into public.daily_entries(user_id,date,kind,place_id,place_version_id) values(${userId},${date},'day',${place.id},${version.id})`;
    }
    for(const segment of segments)await db`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version) values(${userId},${date},${segment.placeVersionId},${db.json({type:'observed',source:'frost',date,kind:'day',timeZone:'Europe/Oslo',placeName:segment.placeName,dailySummary:{version:1,date,timeZone:'Europe/Oslo',timeWindow:{startAt:'2026-09-11T22:00:00.000Z',endAt:'2026-09-12T22:00:00.000Z'},segments}})},'synthetic-partial')`;
    expect((await getDay(userId,date,'day')).weather?.dailySummary?.segments).toHaveLength(2);
    await db`delete from public.daily_entries where user_id=${userId} and date=${date}`;
    expect((await getDay(userId,date,'day')).weather?.dailySummary?.segments).toHaveLength(2);
    await db`update public.stays set confirmed=false where user_id=${userId} and id=${segments[1].stayId}`;
    expect((await getDay(userId,date,'day')).weather?.dailySummary?.segments.map(s=>s.placeName)).toEqual(['A']);
    await db`update public.stays set end_at='2026-09-12T10:00:00Z' where user_id=${userId} and id=${segments[0].stayId}`;
    expect((await getDay(userId,date,'day')).weather).toBeNull();
  });
  it("does not return stale historical forecasts for an explicit place",async()=>{
    const db=getDb(),date='2026-09-13';
    const [place]=await db`insert into public.places(user_id,name,time_zone) values(${userId},'Synthetic forecast','Europe/Oslo') returning id`;
    const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${place.id},1,'{"timeZone":"Europe/Oslo"}') returning id`;
    await db`insert into public.daily_entries(user_id,date,kind,place_id,place_version_id) values(${userId},${date},'day',${place.id},${version.id})`;
    await db`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version) values(${userId},${date},${version.id},${db.json({type:'forecast',source:'met',date,placeName:'Synthetic forecast',timeZone:'Europe/Oslo'})},'synthetic-forecast')`;
    expect((await getDay(userId,date,'day')).weather).toBeNull();
  });
  it("keeps measured summary evidence while removing remaining forecasts after a day becomes historical",async()=>{
    const db=getDb(),date='2026-09-14';
    const [place]=await db`insert into public.places(user_id,name,time_zone) values(${userId},'Synthetic mixed','Europe/Oslo') returning id`;
    const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${place.id},1,'{"timeZone":"Europe/Oslo"}') returning id`;
    await db`insert into public.daily_entries(user_id,date,kind,place_id,place_version_id) values(${userId},${date},'day',${place.id},${version.id})`;
    const timeWindow={startAt:'2026-09-13T22:00:00.000Z',endAt:'2026-09-14T22:00:00.000Z'};
    const measured={sampleCount:2,temperatureMin:3,temperatureMax:7};
    for(const type of ['observed','forecast']){
      await db`delete from public.weather_snapshots where user_id=${userId} and date=${date}`;
      await db`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version) values(${userId},${date},${version.id},${db.json({type,source:type==='observed'?'frost':'met',date,timeZone:'Europe/Oslo',dailySummary:{version:1,date,timeZone:'Europe/Oslo',timeWindow,segments:[{placeVersionId:version.id,placeName:'Synthetic mixed',timeZone:'Europe/Oslo',timeWindow,measured,forecast:{sampleCount:2,temperatureMin:8}}]}})},${`synthetic-mixed-${type}`})`;
      const view=(await getDay(userId,date,'day')).weather;
      expect(view?.dailySummary?.segments[0].forecast).toBeNull();
      expect(view?.dailySummary?.segments[0].measured).toEqual(measured);
    }
  });
  it("does not use an evening arrival for the already completed night-to date", async () => {
    const db=getDb();
    const [place]=await db`insert into public.places(user_id,name,time_zone) values(${userId},'Syntetisk hotell','Europe/Oslo') returning id`;
    const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${place.id},1,'{"timeZone":"Europe/Oslo"}') returning id`;
    await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${userId},${place.id},${version.id},'2026-10-22T20:00:00+02:00','2026-10-23T08:00:00+02:00','night',true)`;
    for(const date of ['2026-10-22','2026-10-23']) {
      await db`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version) values(${userId},${date},${version.id},${db.json({type:'observed',date,placeName:'Syntetisk hotell'})},'synthetic')`;
      const start=date==='2026-10-22'?'2026-10-21T23:00:00+02:00':'2026-10-22T23:00:00+02:00';
      const end=`${date}T07:00:00+02:00`;
      await db`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,source,source_provider,external_id,local_time_zone) values(${userId},${date},${start},${end},'{"provider":"demo"}','demo',${'sleep:'+date},'Europe/Oslo')`;
    }
    expect((await getDay(userId,'2026-10-22','night')).weather).toBeNull();
    expect((await getDay(userId,'2026-10-23','night')).weather?.placeName).toBe('Syntetisk hotell');
  });
  it("marks a manual revision as manual and preserves the imported source in its prior snapshot", async () => {
    const db=getDb();const source={provider:'sheet',externalId:'synthetic-source',knownAt:'2026-01-01T12:00:00Z'};
    await db`insert into public.daily_entries(user_id,date,kind,energy,source) values(${userId},'2026-09-01','day',2,${db.json(source)})`;
    const saved=await saveEntry(userId,{date:'2026-09-01',kind:'day',energy:4,note:'Syntetisk manuell endring',factors:[],symptoms:[],expectedRevision:1,rememberedLater:true,requestId:crypto.randomUUID()},'Europe/Oslo');
    expect(saved.source.provider).toBe('manual'); expect(saved.source.knownAt).toBeTruthy();
    const [audit]=await db`select prior_snapshot from public.entry_revisions where user_id=${userId} and entry_id=${saved.id} and revision=2`;
    expect(audit.prior_snapshot.source).toEqual(source);
  });
});
