import { beforeAll,afterAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { enqueueJob,completeJob,type ClaimedJob } from "../src/server/queue";
import { saveEntry } from "../src/server/repository";
import { handleJob } from "../src/worker/handlers";

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const parsed=new URL(testUrl);if(!["localhost","127.0.0.1","[::1]"].includes(parsed.hostname)||parsed.port!=="55332"||parsed.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const owner=crypto.randomUUID();let versionId:string;let placeId:string;
async function lease(id:string):Promise<ClaimedJob>{return await getDb().begin(async tx=>{const token=crypto.randomUUID();const [job]=await tx`update private.jobs set status='running',attempts=attempts+1,lease_token=${token},lease_until=now()+interval '180 seconds' where user_id=${owner} and id=${id} and status='queued' returning *`;if(!job)throw new Error("Synthetic job missing");await tx`select pgmq.set_vt('lifehint_jobs'::text,${job.message_id}::bigint,180)`;return {id:job.id,userId:job.user_id,kind:job.kind,payload:job.payload,accountGeneration:job.account_generation,connectionGeneration:job.connection_generation,provider:job.provider,leaseToken:token,messageId:Number(job.message_id),attempts:job.attempts};}) as ClaimedJob;}
async function analyze(date="2026-10-22"){const queued=await enqueueJob(owner,"insights",{date});const job=await lease(queued.id);await handleJob(job,new AbortController().signal);await completeJob(job);}
beforeAll(async()=>{
  if(!testUrl)return;process.env.DATABASE_URL=testUrl;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${owner},true)`;
  const [place]=await db`insert into public.places(user_id,name,latitude,longitude,time_zone) values(${owner},'PRIVATE_SYNTHETIC_PLACE',5,6,'Europe/Oslo') returning id`;placeId=place.id;
  const [version]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${placeId},1,${db.json({name:"PRIVATE_SYNTHETIC_PLACE",latitude:5,longitude:6,timeZone:"Europe/Oslo"})}) returning id`;versionId=version.id;
  for(let index=0;index<21;index++){
    const date=`2026-10-${String(index+1).padStart(2,"0")}`,night=`2026-10-${String(index+2).padStart(2,"0")}`;
    await db`insert into public.daily_entries(user_id,date,kind,energy,note,factors,symptoms,place_id,place_version_id,source) values(${owner},${date},'day',${index<7?4:2},'PRIVATE_SYNTHETIC_NOTE',${db.json([{code:"exercise",label:"Trening",value:index<7}])},${db.json(index===0?[{code:"synthetic_symptom",label:"PRIVATE_SYNTHETIC_SYMPTOM",notes:"PRIVATE_SYNTHETIC_NOTES"}]:[])},${index===0?placeId:null},${index===0?versionId:null},'{"provider":"demo"}')`;
    await db`insert into public.daily_metrics(user_id,date,code,label,value,unit,source,source_provider,external_id,local_time_zone) values(${owner},${night},'sleep_duration','Søvnlengde',${index<7?28800:25200},'s','{"provider":"garmin"}','garmin',${`synthetic:sleep:${index}`},'Europe/Oslo')`;
  }
  await db`insert into public.daily_entries(user_id,date,kind,quality,note) values(${owner},'2026-10-02','night',4,'PRIVATE_SYNTHETIC_NIGHT_NOTE')`;
  await db`insert into public.health_events(user_id,type,title,start_date,end_date,notes,source) values(${owner},'other','PRIVATE_SYNTHETIC_EVENT','2026-10-05','2026-10-06','PRIVATE_SYNTHETIC_EVENT_NOTES','{"provider":"demo"}')`;
  await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${placeId},${versionId},'2026-10-05T22:00:00Z','2026-10-06T22:00:00Z','day',true)`;
});
afterAll(async()=>{if(!testUrl)return;const db=getDb();const jobs=await db`select message_id from private.jobs where user_id=${owner}`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id=${owner}`;await db.end();});
describe.skipIf(!testUrl)("owned context insight binding",()=>{
  it("persists factor relationships with paired source counts and replaces a factor-only edit immutably",async()=>{
    const db=getDb();await analyze();
    const originals=await db`select * from public.insight_snapshots where user_id=${owner} and date='2026-10-22' order by id`;
    const relationships=originals.filter(row=>row.data.category==="possible_relationship");expect(relationships).toHaveLength(2);
    const energy=relationships.find(row=>row.data.metrics[0].code==="energy")!;
    expect(energy.data.metrics[0]).toMatchObject({value:4,baseline:2,delta:2});expect(energy.data.sourceRefs).toHaveLength(42);expect(energy.data.metrics.find((metric:{code:string})=>metric.code.endsWith(":paired_days")).value).toBe(21);
    expect(energy.data.algorithmVersion).toBe(2);expect(energy.data.contextInputs.filter((item:{type:string})=>item.type==="factor")).toHaveLength(21);expect(JSON.stringify(energy.data.contextInputs)).not.toContain("PRIVATE_SYNTHETIC");
    expect(energy.data.contextInputs.some((item:{type:string;value:unknown})=>item.type==="symptom"&&item.value===1)).toBe(true);expect(energy.data.contextInputs.filter((item:{type:string})=>item.type==="event")).toHaveLength(2);
    expect(energy.data.contextInputs.find((item:{type:string;date:string})=>item.type==="place"&&item.date==="2026-10-06")).toMatchObject({value:true,source:{externalId:versionId}});
    await saveEntry(owner,{date:"2026-10-01",kind:"day",energy:4,note:"",factors:[{code:"exercise",label:"Trening",value:false}],symptoms:[],placeId,rememberedLater:false,expectedRevision:1,requestId:crypto.randomUUID()},"Europe/Oslo");
    const [pending]=await db`select id from private.jobs where user_id=${owner} and kind='insights' and payload->>'date'='2026-10-22' and status='queued' order by created_at limit 1`;expect(pending).toBeDefined();
    const job=await lease(pending.id);await handleJob(job,new AbortController().signal);await completeJob(job);
    const [old]=await db`select * from public.insight_snapshots where user_id=${owner} and id=${energy.id}`;expect(old.data).toEqual(energy.data);expect(old.known_at).toEqual(energy.known_at);expect(old.superseded).toBe(true);
    const [next]=await db`select * from public.insight_snapshots where user_id=${owner} and date='2026-10-22' and not superseded limit 1`;expect(next.version).toBe(2);expect(next.input_version).not.toBe(energy.input_version);expect(next.data.contextInputs.find((item:{date:string;type:string})=>item.date==="2026-10-01"&&item.type==="factor").value).toBe(false);
  });
  it("uses only chosen observed weather and hides forecasts, future knowledge and future observations",async()=>{
    const db=getDb();const [other]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${placeId},2,'{"timeZone":"Europe/Oslo"}') returning id`;
    const point={date:"2026-10-01",kind:"day",type:"observed",source:"frost",cloudCover:10,coverage:1,observedAt:"2026-10-01T10:00:00Z",timeZone:"Europe/Oslo",units:{cloudCover:"%"},timeWindow:{startAt:"2026-09-30T22:00:00Z",endAt:"2026-10-01T22:00:00Z"}};
    const insert=async(id:string,data:object,key:string,knownAt:string|null=null)=>{await db`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version,known_at) values(${owner},'2026-10-01',${id},${db.json(data as never)},${key},coalesce(${knownAt}::timestamptz,now()))`;};
    await insert(versionId,point,"synthetic:observed");await insert(versionId,{...point,type:"forecast",source:"met",cloudCover:99},"synthetic:forecast");await insert(other.id,{...point,cloudCover:99},"synthetic:unselected");await insert(versionId,{...point,cloudCover:99},"synthetic:future-known","2099-01-01T00:00:00Z");await insert(versionId,{...point,observedAt:"2099-01-01T00:00:00Z",cloudCover:99},"synthetic:future-observed");
    await db`update public.daily_entries set factors='[{"code":"future_factor","label":"Future","value":true}]',updated_at='2099-01-01' where user_id=${owner} and date='2026-10-21' and kind='day'`;
    await analyze();const [snapshot]=await db`select data from public.insight_snapshots where user_id=${owner} and date='2026-10-22' and not superseded limit 1`;
    const weather=snapshot.data.contextInputs.filter((item:{type:string})=>item.type==="weather");expect(weather).toHaveLength(1);expect(weather[0]).toMatchObject({code:"cloud_cover",unit:"%",kind:"day",value:10,weatherType:"observed"});expect(snapshot.data.contextInputs.some((item:{code:string})=>item.code==="future_factor")).toBe(false);
  });
  it("admits previous-evening night observations only with one fully covering confirmed stay",async()=>{
    const db=getDb();
    await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${placeId},${versionId},'2026-10-02T18:00:00Z','2026-10-03T06:00:00Z','night',true)`;
    const point={date:"2026-10-03",kind:"night",type:"observed",source:"frost",cloudCover:90,coverage:1,observedAt:"2026-10-02T19:00:00Z",timeZone:"Europe/Oslo",units:{cloudCover:"%"},timeWindow:{startAt:"2026-10-02T18:00:00Z",endAt:"2026-10-03T06:00:00Z"}};
    await db`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version) values(${owner},'2026-10-03',${versionId},${db.json(point)},'synthetic:night-window')`;
    await analyze();const [allowed]=await db`select data from public.insight_snapshots where user_id=${owner} and date='2026-10-22' and not superseded limit 1`;
    expect(allowed.data.contextInputs.filter((item:{type:string;date:string;kind:string})=>item.type==="weather"&&item.date==="2026-10-03"&&item.kind==="night")).toHaveLength(1);
    const [other]=await db`select id from public.place_versions where user_id=${owner} and place_id=${placeId} and version=2`;
    await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${placeId},${other.id},'2026-10-02T18:00:00Z','2026-10-03T06:00:00Z','night',true)`;
    await analyze();const [ambiguous]=await db`select data from public.insight_snapshots where user_id=${owner} and date='2026-10-22' and not superseded limit 1`;
    expect(ambiguous.data.contextInputs.filter((item:{type:string;date:string})=>item.type==="weather"&&item.date==="2026-10-03")).toHaveLength(0);
  });
  it("sends only bounded aggregates and restores context templates if consent is revoked during explanation",async()=>{
    const db=getDb(),previousKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY="synthetic-context-key";
    await db`update public.daily_entries set factors='[{"code":"exercise","label":"Trening","value":true}]',updated_at=now() where user_id=${owner} and date='2026-10-01' and kind='day'`;
    await db`update public.daily_entries set factors='[{"code":"exercise","label":"Trening","value":false}]',updated_at=now() where user_id=${owner} and date='2026-10-21' and kind='day'`;
    await db`update public.profiles set is_demo=false,ai_consent=true where user_id=${owner}`;
    let calls=0;
    vi.stubGlobal("fetch",async(_input:RequestInfo|URL,init?:RequestInit)=>{
      calls++;const body=JSON.parse(String(init?.body)),aggregates=JSON.parse(body.input) as {id:string}[];
      expect(JSON.stringify(body)).not.toContain("PRIVATE_SYNTHETIC");expect(JSON.stringify(body)).not.toContain('"latitude"');expect(aggregates.every(item=>!("contextInputs" in item)&&!("inputs" in item))).toBe(true);
      await db`update public.profiles set ai_consent=false where user_id=${owner}`;
      return new Response(JSON.stringify({status:"completed",usage:{input_tokens:100,output_tokens:100},output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({text:"Forklaringen bygger på registrerte observasjoner.",sourceIds:aggregates.map(item=>item.id)})}]}]}),{status:200});
    });
    try {
      await analyze();const rows=await db`select data from public.insight_snapshots where user_id=${owner} and date='2026-10-22' and not superseded`;
      expect(calls).toBe(1);expect(rows.every(row=>row.data.aiGenerated===false)).toBe(true);expect(rows.filter(row=>row.data.category==="possible_relationship")).toHaveLength(2);
    } finally {vi.unstubAllGlobals();if(previousKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=previousKey;await db`update public.profiles set is_demo=true where user_id=${owner}`;}
  });
});
