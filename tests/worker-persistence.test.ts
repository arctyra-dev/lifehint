import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { completeJob,enqueueJob,withActiveJob,type ClaimedJob } from "../src/server/queue";
import { handleJob } from "../src/worker/handlers";
import { persistGarminTx } from "../src/worker/persistence";
import type { NormalizedSyncResult } from "../src/integrations/types";
import { scheduleDueJobs } from "../src/worker/scheduler";
import { localDate,localDayWindow } from "../src/worker/policy";
import { getDay,saveEntry } from "../src/server/repository";
import { savePlace } from "../src/server/places";

const url=process.env.LIFEHINT_TEST_DATABASE_URL;
if(url){const parsed=new URL(url);if(!["localhost","127.0.0.1","[::1]"].includes(parsed.hostname)||parsed.port!=="55332"||parsed.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const owner=crypto.randomUUID(),demo=crypto.randomUUID();
let originalKey:string|undefined;
beforeAll(async()=>{if(!url)return;process.env.DATABASE_URL=url;originalKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY="synthetic-test-key";const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${demo},'authenticated','authenticated',${demo+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo,ai_consent,auto_log) values(${owner},false,true,true),(${demo},true,true,true)`;});
afterAll(async()=>{vi.unstubAllGlobals();if(!url)return;if(originalKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=originalKey;const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${owner},${demo})`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id in (${owner},${demo})`;await db.end();});
async function claimed(kind:string,payload:Record<string,unknown>,userId=owner,queuedId?:string):Promise<ClaimedJob>{const view=queuedId?{id:queuedId}:await enqueueJob(userId,kind,payload);return await getDb().begin(async tx=>{const token=crypto.randomUUID();const [job]=await tx`update private.jobs set status='running',attempts=attempts+1,lease_token=${token},lease_until=now()+interval '180 seconds' where user_id=${userId} and id=${view.id} returning *`;await tx`select pgmq.set_vt('lifehint_jobs'::text,${job.message_id}::bigint,180)`;return {id:job.id,userId:job.user_id,kind:job.kind,payload:job.payload,accountGeneration:job.account_generation,connectionGeneration:job.connection_generation,provider:job.provider,leaseToken:token,messageId:Number(job.message_id),attempts:job.attempts};}) as ClaimedJob;}
const complete=(job:ClaimedJob)=>completeJob(job);
describe.skipIf(!url)("worker persisted binding",()=>{
  it("saves structured capture items with real UUID identities and grouped receipts",async()=>{
    const db=getDb();const [row]=await db`insert into public.captures(user_id,date,kind,request_id,transcript) values(${owner},'2026-10-01','day',${crypto.randomUUID()},'Energi 3. Mentalt stress.') returning id`;
    let calls=0;
    vi.stubGlobal("fetch",async()=>{calls++;return new Response(JSON.stringify({id:"synthetic-response",status:"completed",usage:{input_tokens:100,output_tokens:100},output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({items:[{type:"energy",date:"2026-10-01",kind:"day",label:"Energi",code:null,value:3,severity:null,unit:null,evidence:"Energi 3",negated:false,uncertain:false,dateExplicit:true,kindExplicit:true,clarification:null},{type:"factor",date:"2026-10-01",kind:"day",label:"Mentalt stress",code:"stress",value:true,severity:null,unit:null,evidence:"Mentalt stress",negated:false,uncertain:false,dateExplicit:true,kindExplicit:true,clarification:null}]})}]}]}),{status:200});});
    const job=await claimed("capture",{captureId:row.id,userId:demo,date:"2026-10-02"});await handleJob(job,new AbortController().signal);await complete(job);
    const [entry]=await db`select * from public.daily_entries where user_id=${owner} and date='2026-10-01'`;
    expect(entry.energy).toBe(3);expect(entry.factors).toEqual([{code:"stress",label:"Mentalt stress",value:true}]);
    const items=await db`select id,data from public.capture_items where user_id=${owner} and capture_id=${row.id}`;
    expect(items).toHaveLength(2);expect(items.every(item=>item.id===item.data.id&&item.data.status==="saved")).toBe(true);
    const [receipt]=await db`select result from private.request_receipts where user_id=${owner} and operation=${`capture:${row.id}`}`;expect(receipt.result.entries).toHaveLength(1);
    const [budget]=await db`select spent_usd,reserved_usd from private.budget_months where user_id=${owner}`;expect(Number(budget.spent_usd)).toBe(0.0014);expect(Number(budget.reserved_usd)).toBe(0);expect(calls).toBe(1);
    vi.unstubAllGlobals();
  });
  it("never calls providers for synthetic demo captures",async()=>{
    let calls=0;vi.stubGlobal("fetch",async()=>{calls++;throw new Error("Unexpected provider");});
    const db=getDb();const [row]=await db`insert into public.captures(user_id,date,kind,request_id,transcript) values(${demo},'2026-10-02','day',${crypto.randomUUID()},'Syntetisk tekst') returning id`;
    const job=await claimed("capture",{captureId:row.id},demo);await expect(handleJob(job,new AbortController().signal)).rejects.toThrow("DEMO_PROVIDER_BLOCKED");expect(calls).toBe(0);vi.unstubAllGlobals();
  });
  it("keeps a late extraction as a draft when the original journal was edited",async()=>{
    const db=getDb();const [capture]=await db`insert into public.captures(user_id,date,kind,request_id,transcript,base_revision) values(${owner},'2026-10-01','day',${crypto.randomUUID()},'Energi 2',1) returning id`;
    vi.stubGlobal("fetch",async()=>{
      await saveEntry(owner,{date:"2026-10-01",kind:"day",energy:4,note:"Syntetisk senere redigering",factors:[],symptoms:[],rememberedLater:false,expectedRevision:1,requestId:crypto.randomUUID()},"Europe/Oslo");
      return new Response(JSON.stringify({status:"completed",usage:{input_tokens:100,output_tokens:100},output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({items:[{type:"energy",date:"2026-10-01",kind:"day",label:"Energi",code:null,value:2,severity:null,unit:null,evidence:"Energi 2",negated:false,uncertain:false,dateExplicit:true,kindExplicit:true,clarification:null}]})}]}]}),{status:200});
    });
    const job=await claimed("capture",{captureId:capture.id});await handleJob(job,new AbortController().signal);await complete(job);
    const [entry]=await db`select energy,revision from public.daily_entries where user_id=${owner} and date='2026-10-01'`;
    expect(entry).toMatchObject({energy:4,revision:2});
    const [item]=await db`select data from public.capture_items where user_id=${owner} and capture_id=${capture.id}`;expect(item.data.status).toBe("draft");vi.unstubAllGlobals();
  });
  it("keeps explicit draft-mode extraction unpersisted even when auto-log is enabled",async()=>{
    const db=getDb();const date="2026-10-05";
    const [profile]=await db`select auto_log from public.profiles where user_id=${owner}`;expect(profile.auto_log).toBe(true);
    const [capture]=await db`insert into public.captures(user_id,date,kind,mode,base_revision,request_id,transcript) values(${owner},${date},'day','draft',0,${crypto.randomUUID()},'Syntetisk energi 3') returning id`;
    vi.stubGlobal("fetch",async()=>Response.json({status:"completed",usage:{input_tokens:100,output_tokens:100},output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({items:[{type:"energy",date,kind:"day",label:"Energi",code:null,value:3,severity:null,unit:null,evidence:"energi 3",negated:false,uncertain:false,dateExplicit:true,kindExplicit:true,clarification:null}]})}]}]}));
    try{
      const job=await claimed("capture",{captureId:capture.id});await handleJob(job,new AbortController().signal);await complete(job);
      expect(await db`select id from public.daily_entries where user_id=${owner} and date=${date} and kind='day'`).toHaveLength(0);
      const items=await db`select data from public.capture_items where user_id=${owner} and capture_id=${capture.id}`;expect(items).toHaveLength(1);expect(items[0].data).toMatchObject({type:"energy",value:3,status:"draft"});
    }finally{vi.unstubAllGlobals();}
  });
  it("maps a night capture rating into quality while keeping daytime energy unknown",async()=>{
    const db=getDb();const date="2026-10-06";
    const [capture]=await db`insert into public.captures(user_id,date,kind,mode,base_revision,request_id,transcript) values(${owner},${date},'night','auto',0,${crypto.randomUUID()},'Syntetisk energi 3 for natten') returning id`;
    vi.stubGlobal("fetch",async()=>Response.json({status:"completed",usage:{input_tokens:100,output_tokens:100},output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({items:[{type:"energy",date,kind:"night",label:"Nattvurdering",code:null,value:3,severity:null,unit:null,evidence:"energi 3",negated:false,uncertain:false,dateExplicit:true,kindExplicit:true,clarification:null}]})}]}]}));
    try{
      const job=await claimed("capture",{captureId:capture.id});await handleJob(job,new AbortController().signal);await complete(job);
      const [entry]=await db`select quality,energy from public.daily_entries where user_id=${owner} and date=${date} and kind='night'`;expect(entry).toMatchObject({quality:3,energy:null});
      const [item]=await db`select data from public.capture_items where user_id=${owner} and capture_id=${capture.id}`;expect(item.data.status).toBe("saved");
    }finally{vi.unstubAllGlobals();}
  });
  it("replays normalized imports without duplicate values, provenance or changed known-at",async()=>{
    const db=getDb();const job=await claimed("worker_test",{});
    const result:NormalizedSyncResult={metrics:[{code:"steps",label:"Skritt",value:1234,unit:"steps",date:"2026-10-03",source:{provider:"garmin",externalId:"synthetic:summary",knownAt:"2026-10-03T10:00:00Z"}}],sleepSessions:[],activities:[],rawRecords:[{kind:"summary",externalId:"synthetic:summary",localDate:"2026-10-03",payload:{steps:1234}}],warnings:[]};
    result.sleepSessions.push({id:"synthetic:sleep",nightDate:"2026-10-03",startAt:"2026-10-02T21:00:00Z",endAt:"2026-10-03T05:00:00Z",durationSeconds:28800,score:80,source:{provider:"garmin",externalId:"synthetic:sleep"}});
    result.activities.push({id:"synthetic:activity",name:"Syntetisk tur",type:"walking",startAt:"2026-10-03T10:00:00Z",durationSeconds:1200,distanceMeters:1000,source:{provider:"garmin",externalId:"synthetic:activity"}});
    result.rawRecords.push({kind:"sleep",externalId:"synthetic:sleep",payload:{synthetic:true}},{kind:"activity",externalId:"synthetic:activity",payload:{synthetic:true}});
    await withActiveJob(job,tx=>persistGarminTx(tx,owner,result,"Europe/Oslo"));
    const [first]=await db`select id,known_at from public.daily_metrics where user_id=${owner} and code='steps'`;
    result.metrics[0].source.knownAt="2026-10-04T10:00:00Z";
    await withActiveJob(job,tx=>persistGarminTx(tx,owner,result,"Europe/Oslo"));
    const rows=await db`select id,known_at from public.daily_metrics where user_id=${owner} and code='steps'`;
    expect(rows).toHaveLength(1);expect(rows[0]).toEqual(first);
    expect(await db`select id from public.source_revisions where user_id=${owner} and record_table='daily_metrics'`).toHaveLength(0);
    expect(await db`select id from public.provenance where user_id=${owner} and target_id=${first.id}`).toHaveLength(1);
    expect(await db`select id from public.sleep_sessions where user_id=${owner}`).toHaveLength(1);
    expect(await db`select id from public.activities where user_id=${owner}`).toHaveLength(1);
    await complete(job);
  });
  it("links overnight pulse to the owner's stored charts and keeps a later direct sleep average", async () => {
    const db = getDb();
    const date = "2026-08-10";
    const priorChart = "heart_rate:2026-08-09";
    const currentChart = `heart_rate:${date}`;
    const otherOwnerChart = "heart_rate:2026-08-08";
    const sleep = `sleep:${date}`;
    for (const [userId, docs] of [[owner, [priorChart, currentChart]], [demo, [otherOwnerChart]]] as const) {
      for (const id of docs) await db`insert into public.raw_records(user_id,source_provider,external_id,data)
        values(${userId},'garmin',${id},${db.json({ kind: "heart_rate", payload: { synthetic: true } })})`;
    }
    const base: NormalizedSyncResult = {
      metrics: [{ code: "heart_rate_overnight_average", label: "Gjennomsnittspuls under søvn", date, value: 52, unit: "bpm",
        source: { provider: "garmin", externalId: sleep }, quality: "calculated", rawDependencies: [priorChart, currentChart] }],
      rawRecords: [{ kind: "sleep", externalId: sleep, localDate: date, payload: { synthetic: true } }],
      activities: [], sleepSessions: [], warnings: [],
    };
    const persist = (result: NormalizedSyncResult) => db.begin(tx => persistGarminTx(tx, owner, result, "Europe/Oslo"));
    await expect(persist({ ...base, metrics: [{ ...base.metrics[0], rawDependencies: [otherOwnerChart] }] })).rejects.toThrow("MISSING_GARMIN_METRIC_DEPENDENCY");
    await persist(base);
    await persist(base);
    const [before] = await db`select id from public.daily_metrics where user_id=${owner} and external_id=${sleep} and code='heart_rate_overnight_average'`;
    const links = await db`select r.external_id from public.provenance p join public.raw_records r on r.user_id=p.user_id and r.id=p.raw_record_id
      where p.user_id=${owner} and p.target_id=${before.id} order by r.external_id`;
    expect(links.map(link => link.external_id)).toEqual([priorChart, currentChart, sleep]);
    await persist({ ...base, metrics: [{ ...base.metrics[0], quality: "observed", value: 54, rawDependencies: [] }] });
    await persist(base);
    const [after] = await db`select value,data from public.daily_metrics where user_id=${owner} and id=${before.id}`;
    expect(Number(after.value)).toBe(54);
    expect(after.data).toMatchObject({ quality: "observed" });
  });
  it("builds deterministic demo insights once and caches unchanged evidence",async()=>{
    const db=getDb();await db`insert into public.daily_metrics(user_id,date,code,label,value,unit,source,source_provider,external_id,local_time_zone) values(${demo},'2026-10-04','steps','Skritt',1500,'steps','{"provider":"demo"}','demo','synthetic:steps','Europe/Oslo')`;
    let calls=0;vi.stubGlobal("fetch",async()=>{calls++;throw new Error("Unexpected provider");});
    const first=await claimed("insights",{date:"2026-10-04"},demo);await handleJob(first,new AbortController().signal);await complete(first);
    const second=await claimed("insights",{date:"2026-10-04"},demo);await handleJob(second,new AbortController().signal);await complete(second);
    const rows=await db`select * from public.insight_snapshots where user_id=${demo} and date='2026-10-04'`;
    expect(rows).toHaveLength(1);expect(rows[0].data.category).toBe("insufficient_data");expect(rows[0].data.inputs).toHaveLength(1);expect(calls).toBe(0);vi.unstubAllGlobals();
  });
  it("schedules concurrent daemon passes idempotently and excludes demo provider jobs",async()=>{
    await Promise.all([scheduleDueJobs(new Date("2026-10-23T10:00:00Z")),scheduleDueJobs(new Date("2026-10-23T10:00:00Z"))]);
    const jobs=await getDb()`select kind,count(*)::int as count from private.jobs where user_id=${demo} and kind in ('cleanup','sync_garmin','sync_weather') group by kind`;
    expect(jobs).toEqual([{kind:"cleanup",count:1}]);
  });
  it("fetches today's default once for both periods without creating journal evidence",async()=>{
    const db=getDb(),userId=crypto.randomUUID();
    await db`insert into auth.users(id,aud,role,email) values(${userId},'authenticated','authenticated',${userId+'@synthetic.test'})`;
    try {
      await db`insert into public.profiles(user_id,is_demo) values(${userId},false)`;
      const place=await savePlace(userId,{name:"Syntetisk standardsted",latitude:60,longitude:10,isDefault:true});
      const date=localDate(new Date(),place.timeZone);
      const [queued]=await db`select id from private.jobs where user_id=${userId} and kind='sync_weather' and payload->>'date'=${date}`;
      expect(queued).toBeDefined();
      const time=new Date(Math.floor(Date.now()/3600000)*3600000).toISOString();
      const provider=vi.fn(async()=>Response.json({properties:{timeseries:[{time,data:{instant:{details:{air_temperature:11}}}}]}}));
      vi.stubGlobal("fetch",provider);
      const job=await claimed("sync_weather",{},userId,queued.id);
      await handleJob(job,new AbortController().signal);await complete(job);
      expect(provider).toHaveBeenCalledTimes(1);
      const day=await getDay(userId,date,"day");
      expect(day.weather?.dailySummary?.segments[0]).toMatchObject({placeName:place.name,forecast:{temperatureMin:11}});
      expect((await getDay(userId,date,"night")).weather).toMatchObject({placeName:place.name,temperature:11});
      expect(await db`select id from public.daily_entries where user_id=${userId}`).toHaveLength(0);
      expect(await db`select entry_id from public.weather_links where user_id=${userId}`).toHaveLength(0);
      await db`insert into public.daily_entries(user_id,date,kind) values(${userId},${date},'night')`;
      expect((await getDay(userId,date,"night")).weather).toBeNull();
      expect((await getDay(userId,date,"day")).weather).not.toBeNull();
      const past=await claimed("sync_weather",{date:"2024-01-01"},userId);
      await handleJob(past,new AbortController().signal);await complete(past);
      expect(provider).toHaveBeenCalledTimes(1);
      await savePlace(userId,{isDefault:false},place.id);
      expect((await getDay(userId,date,"day")).weather).toBeNull();
    }finally{
      vi.unstubAllGlobals();
      const jobs=await db`select message_id from private.jobs where user_id=${userId}`;
      for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
      await db`delete from auth.users where id=${userId}`;
    }
  });
  it("uses the frozen explicit location and persists weather idempotently with a private server cache",async()=>{
    const db=getDb(),date=localDate(new Date(),"Europe/Oslo");const day=localDayWindow(date,"Europe/Oslo");
    const at=new Date((Date.parse(day.startAt)+Date.parse(day.endAt))/2).toISOString();
    const [place]=await db`insert into public.places(user_id,name,latitude,longitude,time_zone) values(${owner},'Syntetisk værsted',1,2,'Europe/Oslo') returning id`;
    const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${place.id},1,${db.json({name:"Syntetisk værsted",latitude:1,longitude:2,timeZone:"Europe/Oslo"})}) returning id`;
    await db`insert into public.daily_entries(user_id,date,kind,place_id,place_version_id) values(${owner},${date},'day',${place.id},${version.id})`;
    await db`update public.places set latitude=3,longitude=4,version=2 where user_id=${owner} and id=${place.id}`;
    let calls=0;
    vi.stubGlobal("fetch",async(input:RequestInfo|URL)=>{calls++;const query=new URL(String(input));expect(query.searchParams.get("lat")).toBe("1.0000");expect(query.searchParams.get("lon")).toBe("2.0000");expect(query.href).not.toContain("Syntetisk");return new Response(JSON.stringify({properties:{timeseries:[{time:at,data:{instant:{details:{air_temperature:12,cloud_area_fraction:50,wind_speed:2}},next_1_hours:{details:{precipitation_amount:0}}}}]}}),{status:200,headers:{expires:new Date(Date.now()+3600000).toUTCString()}});});
    for(let n=0;n<2;n++){const job=await claimed("sync_weather",{date});await handleJob(job,new AbortController().signal);await complete(job);}
    const snapshots=await db`select * from public.weather_snapshots where user_id=${owner} and date=${date}`;
    expect(snapshots).toHaveLength(1);expect(snapshots[0].place_version_id).toBe(version.id);expect(snapshots[0].data).toMatchObject({type:"forecast",source:"met",temperature:12,placeName:"Syntetisk værsted"});expect(snapshots[0].data.coverage).toBeLessThan(0.05);expect(calls).toBe(1);vi.unstubAllGlobals();
  });
  it("persists separate daily stay summaries and repeated observed retrieval does not create versions",async()=>{
    const db=getDb(),previousClient=process.env.FROST_CLIENT_ID;process.env.FROST_CLIENT_ID="synthetic-frost-client";
    for(const [name,start,end] of [["A","2026-10-12T00:00:00Z","2026-10-12T12:00:00Z"],["B","2026-10-12T12:00:00Z","2026-10-12T22:00:00Z"]]){
      const [place]=await db`insert into public.places(user_id,name,latitude,longitude,time_zone) values(${owner},${`Synthetic daily ${name}`},1,2,'Europe/Oslo') returning id`;
      const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${place.id},1,${db.json({name:`Synthetic daily ${name}`,latitude:1,longitude:2,timeZone:"Europe/Oslo"})}) returning id`;
      await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${place.id},${version.id},${start},${end},'day',true)`;
    }
    vi.stubGlobal("fetch",async(input:RequestInfo|URL)=>{
      const path=new URL(String(input)).pathname;
      const data=path.includes('/sources/')?[{id:"SN_SYNTHETIC",name:"Synthetic station"}]:path==='/observations/v0.jsonld'?[11,12,13].map(hour=>({sourceId:"SN_SYNTHETIC:0",referenceTime:`2026-10-12T${hour}:00:00Z`,observations:[{elementId:"air_temperature",value:hour,unit:"degC"},{elementId:"sum(precipitation_amount PT1H)",value:1,unit:"mm"}]})):[];
      return Response.json({data});
    });
    try {
      for(let n=0;n<2;n++){const job=await claimed("sync_weather",{date:"2026-10-12",kind:"day"});await handleJob(job,new AbortController().signal);await complete(job);}
      const rows=await db`select data from public.weather_snapshots where user_id=${owner} and date='2026-10-12'`;
      expect(rows).toHaveLength(2);
      const summary=rows[0].data.dailySummary;
      expect(summary.version).toBe(1);expect(summary.segments).toHaveLength(2);
      expect(summary.segments.map((s:{measured:{precipitationTotal:number}})=>s.measured.precipitationTotal).sort()).toEqual([1,2]);
      expect(summary.segments.every((s:{forecast:unknown;measured:{meanAirPressure:unknown}})=>s.forecast===null&&s.measured.meanAirPressure===null)).toBe(true);
      expect(rows[1].data.dailySummary).toEqual(summary);
    } finally {vi.unstubAllGlobals();if(previousClient===undefined)delete process.env.FROST_CLIENT_ID;else process.env.FROST_CLIENT_ID=previousClient;}
  });
  it("maps an evening arrival to the following measured night and preserves the full confirmed stay weather window",async()=>{
    const db=getDb();const previousClient=process.env.FROST_CLIENT_ID;process.env.FROST_CLIENT_ID="synthetic-frost-client";
    const [place]=await db`insert into public.places(user_id,name,latitude,longitude,time_zone) values(${owner},'Syntetisk nattsted',5,6,'Europe/Oslo') returning id`;
    const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${place.id},1,${db.json({name:"Syntetisk nattsted",latitude:5,longitude:6,timeZone:"Europe/Oslo"})}) returning id`;
    await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${place.id},${version.id},'2026-10-10T18:00:00Z','2026-10-11T06:00:00Z','night',true)`;
    await db`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},'2026-10-11','2026-10-10T21:00:00Z','2026-10-11T05:00:00Z',28800,'{"provider":"garmin"}','garmin','synthetic:weather-night','Europe/Oslo')`;
    const [nightEntry]=await db`insert into public.daily_entries(user_id,date,kind,place_id,place_version_id) values(${owner},'2026-10-11','night',${place.id},${version.id}) returning id`;
    const requests:{path:string;window:string|null}[]=[];
    let pressure=1001;
    const observations=Array.from({length:12},(_,hour)=>({sourceId:"SN_SYNTHETIC:0",referenceTime:new Date(Date.parse("2026-10-10T18:00:00Z")+hour*3600000).toISOString(),observations:[{elementId:"air_temperature",value:10,unit:"degC"},{elementId:"cloud_area_fraction",value:50,unit:"%"},{elementId:"sum(precipitation_amount PT1H)",value:0,unit:"mm"},{elementId:"wind_speed",value:2,unit:"m/s"}]}));
    vi.stubGlobal("fetch",async(input:RequestInfo|URL)=>{
      const query=new URL(String(input));requests.push({path:query.pathname,window:query.searchParams.get("referencetime")??query.searchParams.get("validtime")});
      const data=query.pathname==="/sources/v0.jsonld"?[{id:"SN_SYNTHETIC",name:"Syntetisk stasjon",geometry:{coordinates:[6,5]}}]:query.pathname==="/observations/v0.jsonld"?observations.map(row=>({...row,observations:[...row.observations,{elementId:"air_pressure_at_sea_level",value:pressure,unit:"hPa"}]})):[];
      return new Response(JSON.stringify({data}),{status:200});
    });
    try {
      const arrival=await claimed("sync_weather",{date:"2026-10-10",kind:"night"});await handleJob(arrival,new AbortController().signal);await complete(arrival);
      expect(requests).toHaveLength(0);
      const nextNight=await claimed("sync_weather",{date:"2026-10-11",kind:"night"});await handleJob(nextNight,new AbortController().signal);await complete(nextNight);
      expect(requests).toHaveLength(3);
      expect(requests.find(request=>request.path==='/sources/v0.jsonld')?.window).toBe('2026-10-10/2026-10-11');
      expect(requests.filter(request=>request.path!=='/sources/v0.jsonld').every(request=>request.window==="2026-10-10T18:00:00.000Z/2026-10-11T06:00:00.000Z")).toBe(true);
      const [snapshot]=await db`select * from public.weather_snapshots where user_id=${owner} and date='2026-10-11' and place_version_id=${version.id}`;
      expect(snapshot.data).toMatchObject({date:"2026-10-11",kind:"night",type:"observed",temporalCoverage:1,timeWindow:{startAt:"2026-10-10T18:00:00.000Z",endAt:"2026-10-11T06:00:00.000Z"},sleepWindow:{startAt:"2026-10-10T21:00:00.000Z",endAt:"2026-10-11T05:00:00.000Z"}});
      const [raw]=await db`select data from public.raw_records where user_id=${owner} and source_provider='frost' and external_id=${`observed:${version.id}:2026-10-11:night`}`;
      expect(raw.data.raw).toHaveLength(12);expect(raw.data.raw[0].referenceTime).toBe("2026-10-10T18:00:00.000Z");
      expect(await db`select id from public.weather_links where user_id=${owner} and entry_id=${nightEntry.id} and weather_snapshot_id=${snapshot.id}`).toHaveLength(1);
      expect(snapshot.data.airPressure).toBe(1001);
      pressure=1002;
      const revised=await claimed("sync_weather",{date:"2026-10-11",kind:"night"});await handleJob(revised,new AbortController().signal);await complete(revised);
      const revisions=await db`select data from public.weather_snapshots where user_id=${owner} and date='2026-10-11' and place_version_id=${version.id} order by known_at`;
      expect(revisions.map(row=>row.data.airPressure)).toEqual([1001,1002]);
    } finally {vi.unstubAllGlobals();if(previousClient===undefined)delete process.env.FROST_CLIENT_ID;else process.env.FROST_CLIENT_ID=previousClient;}
  });
});
