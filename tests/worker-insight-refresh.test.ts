import { beforeAll,afterAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { saveEntry } from "../src/server/repository";
import { completeJob,enqueueJob,type ClaimedJob } from "../src/server/queue";
import { handleJob } from "../src/worker/handlers";

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||url.port!=="55332"||url.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const owner=crypto.randomUUID();
// Lease only this test's owned row: other test files share the physical pgmq queue.
async function leaseOwnJob(id:string):Promise<ClaimedJob>{return await getDb().begin(async tx=>{const token=crypto.randomUUID();const [job]=await tx`update private.jobs set status='running',attempts=attempts+1,lease_token=${token},lease_until=now()+interval '180 seconds' where user_id=${owner} and id=${id} and status='queued' returning *`;if(!job)throw new Error("Synthetic job missing");await tx`select pgmq.set_vt('lifehint_jobs'::text,${job.message_id}::bigint,180)`;return {id:job.id,userId:job.user_id,kind:job.kind,payload:job.payload,accountGeneration:job.account_generation,connectionGeneration:job.connection_generation,provider:job.provider,leaseToken:token,messageId:Number(job.message_id),attempts:job.attempts};}) as ClaimedJob;}
beforeAll(async()=>{if(!testUrl)return;process.env.DATABASE_URL=testUrl;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${owner},true)`;});
afterAll(async()=>{if(!testUrl)return;const db=getDb();const jobs=await db`select message_id from private.jobs where user_id=${owner}`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id=${owner}`;await db.end();});
describe.skipIf(!testUrl)("historical insight replacement",()=>{
  it("replaces October20 after an October1 edit while preserving the old snapshot and known-at",async()=>{
    const db=getDb();await db`insert into public.daily_entries(user_id,date,kind,energy) values(${owner},'2026-10-01','day',3),(${owner},'2026-10-20','day',4)`;
    const initial=await enqueueJob(owner,"insights",{date:"2026-10-20"});const first=await leaseOwnJob(initial.id);await handleJob(first,new AbortController().signal);await completeJob(first);
    const [original]=await db`select * from public.insight_snapshots where user_id=${owner} and date='2026-10-20'`;
    const input={date:"2026-10-01",kind:"day" as const,energy:5,note:"Syntetisk historisk rettelse",factors:[],symptoms:[],rememberedLater:false,expectedRevision:1,requestId:crypto.randomUUID()};
    await saveEntry(owner,input,"Europe/Oslo");await saveEntry(owner,input,"Europe/Oslo");
    const replacements=await db`select * from private.jobs where user_id=${owner} and kind='insights' and payload->>'date'='2026-10-20' and status='queued'`;
    expect(replacements).toHaveLength(1);
    const [superseded]=await db`select * from public.insight_snapshots where user_id=${owner} and id=${original.id}`;
    expect(superseded.superseded).toBe(true);expect(superseded.data).toEqual(original.data);expect(superseded.known_at).toEqual(original.known_at);
    for(let n=0;n<43;n++){const [queued]=await db`select id from private.jobs where user_id=${owner} and status='queued' order by created_at limit 1`;if(!queued)break;const job=await leaseOwnJob(queued.id);await handleJob(job,new AbortController().signal);await completeJob(job);}
    const rows=await db`select * from public.insight_snapshots where user_id=${owner} and date='2026-10-20' order by version`;
    expect(rows).toHaveLength(2);expect(rows[0].id).toBe(original.id);expect(rows[0].known_at).toEqual(original.known_at);expect(rows[1].version).toBe(2);expect(rows[1].data.inputs.find((item:{date:string})=>item.date==="2026-10-01").value).toBe(5);
    await saveEntry(owner,{...input,energy:2,expectedRevision:2,requestId:crypto.randomUUID()},"Europe/Oslo");
    expect(await db`select id from private.jobs where user_id=${owner} and kind='insights' and payload->>'date'='2026-10-20' and status='queued'`).toHaveLength(1);
  });
  it("does not create versions when an explicit refresh has unchanged inputs",async()=>{
    const db=getDb();const date="2026-10-23";await db`insert into public.daily_entries(user_id,date,kind,energy) values(${owner},${date},'day',3)`;
    const first=await enqueueJob(owner,"insights",{date});const firstJob=await leaseOwnJob(first.id);await handleJob(firstJob,new AbortController().signal);await completeJob(firstJob);
    const before=await db`select id,version,known_at from public.insight_snapshots where user_id=${owner} and date=${date} order by id`;
    expect(before.length).toBeGreaterThan(0);
    const again=await enqueueJob(owner,"insights",{date});const job=await leaseOwnJob(again.id);await handleJob(job,new AbortController().signal);await completeJob(job);
    expect(await db`select id,version,known_at from public.insight_snapshots where user_id=${owner} and date=${date} order by id`).toEqual(before);
  });
  it("coalesces running computation but schedules a successor after its final hash check",async()=>{
    const db=getDb();const initial=await enqueueJob(owner,"insights",{date:"2026-10-22"});const running=await leaseOwnJob(initial.id);
    const input={date:"2026-10-22",kind:"day" as const,energy:3,note:"Syntetisk samtidighet",factors:[],symptoms:[],rememberedLater:false,requestId:crypto.randomUUID()};
    await saveEntry(owner,input,"Europe/Oslo");
    expect(await db`select id from private.jobs where user_id=${owner} and kind='insights' and payload->>'date'='2026-10-22' and status='queued'`).toHaveLength(0);
    await handleJob(running,new AbortController().signal);
    const edit={...input,energy:4,expectedRevision:1,requestId:crypto.randomUUID()};await saveEntry(owner,edit,"Europe/Oslo");await saveEntry(owner,edit,"Europe/Oslo");
    const queued=await db`select id from private.jobs where user_id=${owner} and kind='insights' and payload->>'date'='2026-10-22' and status='queued'`;expect(queued).toHaveLength(1);
    await completeJob(running);const successor=await leaseOwnJob(queued[0].id);await handleJob(successor,new AbortController().signal);await completeJob(successor);
    const rows=await db`select data,version,superseded from public.insight_snapshots where user_id=${owner} and date='2026-10-22' order by version`;
    expect(rows).toHaveLength(2);expect(rows[0]).toMatchObject({version:1,superseded:true});expect(rows[0].data.metrics[0].value).toBe(3);expect(rows[1].data.metrics[0].value).toBe(4);
  });
});
