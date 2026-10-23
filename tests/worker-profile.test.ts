import { beforeAll,afterAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { enqueueJob } from "../src/server/queue";
import { updateProfileWithInsights } from "../src/server/profile-jobs";
import { scheduledRequestId } from "../src/worker/scheduler";

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const parsed=new URL(testUrl);if(!["localhost","127.0.0.1","[::1]"].includes(parsed.hostname)||parsed.port!=="55332"||parsed.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const owner=crypto.randomUUID(),clock=new Date("2026-10-23T11:30:00Z"),oldZone="Etc/GMT+12",newZone="Pacific/Kiritimati";
beforeAll(async()=>{if(!testUrl)return;process.env.DATABASE_URL=testUrl;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'})`;await db`insert into public.profiles(user_id,time_zone,is_demo) values(${owner},${oldZone},true)`;});
afterAll(async()=>{if(!testUrl)return;const db=getDb();const jobs=await db`select message_id from private.jobs where user_id=${owner}`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id=${owner}`;await db.end();});
async function finishFixtureJob(id:string){await getDb().begin(async tx=>{const [job]=await tx`update private.jobs set status='succeeded',payload='{}' where user_id=${owner} and id=${id} returning message_id`;await tx`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;});}
describe.skipIf(!testUrl)("timezone profile refresh",()=>{
  it("schedules the new local date across midnight and a fresh return-date job despite completed scheduler IDs",async()=>{
    const db=getDb();const [oldSnapshot]=await db`insert into public.insight_snapshots(user_id,date,data,input_version,known_at) values(${owner},'2026-10-22','{"timeZone":"Etc/GMT+12","title":"Syntetisk historisk innsikt","inputs":[]}','synthetic:old-zone','2026-10-22T23:00:00Z') returning *`;
    const [source]=await db`insert into public.daily_metrics(user_id,date,code,label,value,unit,source,source_provider,external_id,local_time_zone) values(${owner},'2026-10-22','steps','Skritt',1234,'steps','{"provider":"demo"}','demo','synthetic:profile-zone',${oldZone}) returning *`;
    const oldJob=await enqueueJob(owner,"insights",{date:"2026-10-22"},scheduledRequestId(owner,"insights","2026-10-23:00"));await finishFixtureJob(oldJob.id);
    const updated=await updateProfileWithInsights(owner,{timeZone:newZone,displayName:"Syntetisk profil"},clock);expect(updated.time_zone).toBe(newZone);
    const next=await db`select * from private.jobs where user_id=${owner} and kind='insights' and status='queued'`;expect(next).toHaveLength(1);expect(next[0].payload.date).toBe("2026-10-24");
    await updateProfileWithInsights(owner,{timeZone:newZone,autoLog:true},clock);expect(await db`select id from private.jobs where user_id=${owner} and status='queued'`).toHaveLength(1);
    await finishFixtureJob(next[0].id);await updateProfileWithInsights(owner,{timeZone:oldZone,aiConsent:true},clock);
    const returned=await db`select * from private.jobs where user_id=${owner} and status='queued'`;expect(returned).toHaveLength(1);expect(returned[0].payload.date).toBe("2026-10-22");expect(returned[0].id).not.toBe(oldJob.id);
    const [unchanged]=await db`select * from public.insight_snapshots where user_id=${owner} and id=${oldSnapshot.id}`;expect(unchanged.data).toEqual(oldSnapshot.data);expect(unchanged.known_at).toEqual(oldSnapshot.known_at);expect(unchanged.superseded).toBe(false);expect(unchanged.input_version).toBe(oldSnapshot.input_version);
    const [preserved]=await db`select * from public.daily_metrics where user_id=${owner} and id=${source.id}`;expect(preserved).toEqual(source);
    const [profile]=await db`select * from public.profiles where user_id=${owner}`;expect(profile).toMatchObject({display_name:"Syntetisk profil",time_zone:oldZone,auto_log:true,ai_consent:true});
    expect(await db`select id from public.consent_events where user_id=${owner} and feature='openai' and granted`).toHaveLength(1);
  });
  it("coalesces running computation but queues one successor after the final insight check",async()=>{
    const db=getDb();const queued=await enqueueJob(owner,"insights",{date:"2026-10-24",insightChecked:false});
    await db`update private.jobs set status='running' where user_id=${owner} and id=${queued.id}`;
    await updateProfileWithInsights(owner,{timeZone:newZone},clock);expect(await db`select id from private.jobs where user_id=${owner} and status='queued' and payload->>'date'='2026-10-24'`).toHaveLength(0);
    await db`update private.jobs set payload=payload||'{"insightChecked":true}' where user_id=${owner} and id=${queued.id}`;
    await updateProfileWithInsights(owner,{timeZone:oldZone},clock);await updateProfileWithInsights(owner,{timeZone:newZone},clock);
    expect(await db`select id from private.jobs where user_id=${owner} and status='queued' and payload->>'date'='2026-10-24'`).toHaveLength(1);
  });
});
