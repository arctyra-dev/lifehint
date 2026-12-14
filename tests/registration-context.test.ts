import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getDb } from "../src/server/db";
import { getDay, getPersonalFactors, getHistory, saveEntry, undoEntry } from "../src/server/repository";
import { savePlace } from "../src/server/places";
import { createCapture,resolveCapture,undoCapture } from "../src/server/captures";
import { assertTestDatabase } from "../scripts/local";

const url = process.env.LIFEHINT_TEST_DATABASE_URL;
if (url) assertTestDatabase(url);
const owner = crypto.randomUUID(), other = crypto.randomUUID();
beforeAll(async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  for (const id of [owner, other]) {
    await getDb()`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;
    await getDb()`insert into public.profiles(user_id,is_demo) values(${id},true)`;
  }
});
afterAll(async () => {
  if(!url)return;
  const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${owner},${other})`;
  for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
  await db`delete from auth.users where id in (${owner},${other})`;await db.end();
});
const input = (date: string, placeId: string | null, extra = {}) => ({date,kind:"day" as const,note:"Independent synthetic journal",factors:[],symptoms:[],placeId,requestId:crypto.randomUUID(),rememberedLater:true,...extra});

describe.skipIf(!url)("journal place and frozen timezone context", () => {
  it("reuses custom names by owner and period without copying values or creating duplicate choices", async () => {
    const factor = { code: "custom_first", label: "Syntetisk valg", value: "Bare denne dagen" };
    for (const date of ["2026-03-01", "2026-03-02"]) {
      await saveEntry(owner, input(date, null, { factors: [factor] }), "Europe/Oslo");
    }
    await saveEntry(owner, input("2026-03-03", null, { factors: [
      { ...factor, code: "custom_second", label: " SYNTETISK VALG " },
      { ...factor, code: "custom_duplicate", label: "Alkohol" },
    ] }), "Europe/Oslo");
    expect(await getPersonalFactors(owner, "day")).toEqual([
      { code: factor.code, label: factor.label, group: "Egne", periods: ["day"] },
    ]);
    expect(await getPersonalFactors(other, "day")).toEqual([]);
    expect(await getPersonalFactors(owner, "night")).toEqual([]);
  });
  it("keeps batched history identical to day details across owners and daylight-saving changes", async () => {
    const dates = ["2026-10-24", "2026-10-25", "2026-10-26"];
    const db = getDb();
    await saveEntry(owner, input(dates[1], null, { energy: 3 }), "Europe/Oslo");
    await saveEntry(other, input(dates[0], null, { energy: 5 }), "Europe/Oslo");
    for (const [user, value] of [[owner, 700], [other, 900]] as const) {
      await db`insert into public.daily_metrics(user_id,date,code,label,value,unit,source,source_provider,external_id,local_time_zone)
        values(${user},${dates[1]},'steps','Skritt',${value},'steps','{"provider":"demo"}','demo','synthetic:history-steps','Europe/Oslo')`;
    }
    await db`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,duration_seconds,source,source_provider,external_id,local_time_zone)
      values(${owner},${dates[1]},'2026-10-24T21:00:00Z','2026-10-25T06:00:00Z',32400,'{"provider":"demo"}','demo','synthetic:history-sleep','Europe/Oslo')`;
    await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone)
      values(${owner},'2026-10-24T23:30:00Z','Synthetic night-crossing activity','synthetic',600,'{"provider":"demo"}','demo','synthetic:history-activity','Europe/Oslo')`;
    await db`insert into public.health_events(user_id,type,title,start_date,end_date,source)
      values(${owner},'other','Synthetic ongoing event','2026-10-23',${dates[1]},'{"provider":"demo"}'),
        (${other},'other','Synthetic other owner event',${dates[0]},null,'{"provider":"demo"}')`;
    const sequential = [];
    for (const date of dates) {
      sequential.push(await getDay(owner, date, "day"), await getDay(owner, date, "night"));
    }
    const history = await getHistory(owner, dates[0], dates[2]);
    // The individual day view enriches Garmin HRV. The batched date-card view
    // intentionally skips that extra lookup.
    expect(history.every(day => !Object.hasOwn(day, "garminHrv"))).toBe(true);
    expect(sequential.filter(day => day.kind === "day").every(day => day.garminHrv === null)).toBe(true);
    expect(history).toEqual(sequential.map(day => {
      const projection = { ...day };
      delete projection.garminHrv;
      return projection;
    }));
    expect(history.map(({ date, kind }) => [date, kind])).toEqual(dates.flatMap(date => [[date, "day"], [date, "night"]]));
    expect(history[0].entry).toBeNull();
    expect(history[2].metrics.map(metric => metric.value)).toEqual([700]);
    expect(history[0].activities).toEqual([]);
    expect(history[2].activities.map(activity => activity.name)).toEqual(["Synthetic night-crossing activity"]);
    expect(history[0].events.map(event => event.title)).toEqual(["Synthetic ongoing event"]);
    expect(history[4].events).toEqual([]);
  });
  it("rejects impossible calendar dates before SQL and validates the selected location across the date line",async()=>{
    await expect(saveEntry(owner,input("2026-02-30",null),"Europe/Oslo")).rejects.toMatchObject({status:400,code:"INVALID_DATE"});
    const west=await savePlace(owner,{name:"Synthetic date west",latitude:40.71,longitude:-74.01,favorite:false,isDefault:true});
    const east=await savePlace(owner,{name:"Synthetic date east",latitude:1.8721,longitude:-157.4278,favorite:false});
    expect(east.timeZone).toBe("Pacific/Kiritimati");
    vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date("2026-08-09T10:00:00Z"));
    try {
      const saved=await saveEntry(owner,input("2026-08-10",east.id),west.timeZone);
      expect(saved).toMatchObject({timeZone:"Pacific/Kiritimati",rememberedLater:false});
      await expect(saveEntry(owner,input("2026-08-10",west.id,{expectedRevision:saved.revision}),west.timeZone)).rejects.toMatchObject({status:400,code:"FUTURE_DATE"});
    }finally{vi.useRealTimers();}
  });
  it("freezes text interpretation context and restores prior timezone on capture undo",async()=>{
    const home=await savePlace(owner,{name:"Synthetic text place",latitude:59.91,longitude:10.75,favorite:true});
    const entry=await saveEntry(owner,input("2026-07-01",null),"Europe/Oslo");
    const capture=await createCapture(owner,{text:"Independent synthetic note",date:"2026-07-01",kind:"day",placeId:home.id,requestId:crypto.randomUUID()});
    const [row]=await getDb()`select * from public.captures where user_id=${owner} and id=${capture.id}`;
    expect(row.context_time_zone).toBe("Europe/Oslo");expect(row.context_place_id).toBe(home.id);
    await savePlace(owner,{latitude:40.71,longitude:-74.01,isDefault:true},home.id);
    const item={id:crypto.randomUUID(),type:"note" as const,date:"2026-07-01",kind:"day" as const,label:"Synthetic",value:"Synthetic additional note",status:"saved" as const,clarification:null};
    await getDb()`update public.captures set status='needs_clarification' where user_id=${owner} and id=${capture.id}`;
    await getDb()`insert into public.capture_items(id,user_id,capture_id,data) values(${item.id},${owner},${capture.id},${getDb().json({...item,status:"draft"})})`;
    await resolveCapture(owner,capture.id,[item],crypto.randomUUID());
    expect((await getDay(owner,"2026-07-01","day")).entry).toMatchObject({placeId:home.id,timeZone:"Europe/Oslo"});
    await undoCapture(owner,capture.id,crypto.randomUUID());
    expect((await getDay(owner,"2026-07-01","day")).entry).toMatchObject({placeId:null,timeZone:entry.timeZone,note:entry.note});
  });
  it("serializes defaults independently from favorites and derives timezone instead of trusting input", async () => {
    const a = await savePlace(owner, {name:"Synthetic Oslo",latitude:59.91,longitude:10.75,timeZone:"America/New_York",favorite:false,isDefault:true});
    expect(a.timeZone).toBe("Europe/Oslo");
    const b = await savePlace(owner, {name:"Synthetic New York",latitude:40.71,longitude:-74.01,favorite:true});
    await Promise.all([savePlace(owner,{isDefault:true},a.id),savePlace(owner,{isDefault:true},b.id)]);
    const [profile] = await getDb()`select default_place_id,time_zone from public.profiles where user_id=${owner}`;
    expect([a.id,b.id]).toContain(profile.default_place_id);
    expect(profile.time_zone).toBe(profile.default_place_id===a.id?"Europe/Oslo":"America/New_York");
    await expect(savePlace(other,{isDefault:true},a.id)).rejects.toMatchObject({status:404});
    await savePlace(owner,{isDefault:true},a.id);
    expect((await getDay(owner,"2026-08-01","night")).registrationContext).toMatchObject({placeId:a.id,timeZone:"Europe/Oslo",source:"default"});
    expect((await getDay(owner,"2026-08-01","night")).entry).toBeNull();
    const [count]=await getDb()`select count(*)::int as n from public.stays where user_id=${owner}`;
    expect(count.n).toBe(0);
    await savePlace(owner,{archived:true},a.id);
    const [cleared]=await getDb()`select default_place_id,time_zone from public.profiles where user_id=${owner}`;
    expect(cleared.default_place_id).toBeNull(); expect(cleared.time_zone).toBe("Europe/Oslo");
  });
  it("keeps explicit unknown and dated place versions through default changes and undo", async () => {
    const home=await savePlace(owner,{name:"Synthetic home",latitude:59.91,longitude:10.75,favorite:true,isDefault:true});
    const unknown=await saveEntry(owner,input("2026-08-02",null),"Europe/Oslo");
    const located=await saveEntry(owner,input("2026-08-03",home.id),"Europe/Oslo");
    await savePlace(owner,{latitude:40.71,longitude:-74.01},home.id);
    expect((await getDay(owner,"2026-08-02","day")).registrationContext).toMatchObject({placeId:null,timeZone:unknown.timeZone,source:"entry"});
    expect((await getDay(owner,"2026-08-03","day")).registrationContext).toMatchObject({placeId:home.id,placeVersionId:located.placeVersionId,timeZone:"Europe/Oslo"});
    const changed=await saveEntry(owner,input("2026-08-03",null,{expectedRevision:1}),"America/New_York");
    await undoEntry(owner,changed.id,changed.revision,crypto.randomUUID());
    const restored=(await getDay(owner,"2026-08-03","day")).entry;
    expect(restored).toMatchObject({placeId:home.id,placeVersionId:located.placeVersionId,timeZone:"Europe/Oslo"});
  });
  it("restores an archived historical place while rejecting new selection of it",async()=>{
    const a=await savePlace(owner,{name:"Synthetic archived history",latitude:59.91,longitude:10.75,favorite:false});
    const b=await savePlace(owner,{name:"Synthetic replacement",latitude:40.71,longitude:-74.01,favorite:false});
    const first=await saveEntry(owner,input("2026-07-03",a.id),"Europe/Oslo");
    const next=await saveEntry(owner,input("2026-07-03",b.id,{expectedRevision:first.revision}),"Europe/Oslo");
    await savePlace(owner,{archived:true},a.id);
    await expect(saveEntry(owner,input("2026-07-04",a.id),"Europe/Oslo")).rejects.toMatchObject({status:400});
    await undoEntry(owner,next.id,next.revision,crypto.randomUUID());
    expect((await getDay(owner,"2026-07-03","day")).entry).toMatchObject({placeId:a.id,placeVersionId:first.placeVersionId,timeZone:first.timeZone});
  });
  it("uses frozen legacy revision metadata without rewriting original snapshot JSON",async()=>{
    const db=getDb(),date="2026-07-06";
    const [entry]=await db`insert into public.daily_entries(user_id,date,kind,note,local_time_zone,time_zone_source) values(${owner},${date},'night','Synthetic legacy note','Europe/Oslo','legacy_fallback') returning *`;
    const original={id:entry.id,date,kind:"night",revision:1,note:"Synthetic legacy note",placeId:null,factors:[],symptoms:[],energy:null,quality:null,rememberedLater:false,source:{provider:"sheet"}};
    await db`insert into public.entry_revisions(user_id,entry_id,revision,request_id,snapshot,snapshot_time_zone,snapshot_time_zone_source) values(${owner},${entry.id},1,${crypto.randomUUID()},${db.json(original)},'Europe/Oslo','legacy_fallback')`;
    const place=await savePlace(owner,{name:"Synthetic legacy replacement",latitude:40.71,longitude:-74.01,favorite:false,isDefault:true});
    const edited=await saveEntry(owner,{...input(date,place.id,{expectedRevision:1}),kind:"night"},place.timeZone);
    await undoEntry(owner,edited.id,edited.revision,crypto.randomUUID());
    const restored=(await getDay(owner,date,"night")).entry;
    expect(restored).toMatchObject({placeId:null,timeZone:"Europe/Oslo",timeZoneSource:"legacy_fallback",note:"Synthetic legacy note"});
    const [unchanged]=await db`select snapshot from public.entry_revisions where user_id=${owner} and entry_id=${entry.id} and revision=1`;
    expect(unchanged.snapshot).toEqual(original);
  });
  it("enforces default and place-version ownership in database references",async()=>{
    const place=await savePlace(owner,{name:"Synthetic ownership place",latitude:59.91,longitude:10.75,favorite:false});
    await expect(getDb()`update public.profiles set default_place_id=${place.id} where user_id=${other}`).rejects.toMatchObject({code:"23503"});
    const [v]=await getDb()`select id from public.place_versions where user_id=${owner} and place_id=${place.id} and version=${place.version}`;
    const different=await savePlace(owner,{name:"Synthetic other place",latitude:40.71,longitude:-74.01,favorite:false});
    await expect(saveEntry(owner,input("2026-07-07",different.id,{placeVersionId:v.id}),"Europe/Oslo")).rejects.toMatchObject({status:400});
  });
  it("prefers a confirmed relevant stay and makes conflicting stays explicit",async()=>{
    const a=await savePlace(owner,{name:"Synthetic A",latitude:59.91,longitude:10.75,favorite:true,isDefault:true});
    const b=await savePlace(owner,{name:"Synthetic B",latitude:40.71,longitude:-74.01,favorite:false});
    const [v]=await getDb()`select id from public.place_versions where user_id=${owner} and place_id=${b.id} and version=${b.version}`;
    await getDb()`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${b.id},${v.id},'2026-08-04T00:00:00Z','2026-08-06T00:00:00Z','both',true)`;
    expect((await getDay(owner,"2026-08-05","day")).registrationContext).toMatchObject({placeId:b.id,source:"stay",timeZone:"America/New_York"});
    await savePlace(owner,{latitude:59.91,longitude:10.75},b.id);
    expect((await getDay(owner,"2026-08-05","day")).stays?.[0]).toMatchObject({timeZone:"America/New_York",placeVersionId:v.id});
    const [av]=await getDb()`select id from public.place_versions where user_id=${owner} and place_id=${a.id} and version=${a.version}`;
    await getDb()`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${a.id},${av.id},'2026-08-04T00:00:00Z','2026-08-06T00:00:00Z','both',true)`;
    expect((await getDay(owner,"2026-08-05","day")).registrationContext).toMatchObject({placeId:null,source:"ambiguous"});
    await expect(saveEntry(other,input("2026-08-05",b.id,{placeVersionId:v.id}),"Europe/Oslo")).rejects.toMatchObject({status:400});
  });
});
