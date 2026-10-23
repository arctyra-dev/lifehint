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
