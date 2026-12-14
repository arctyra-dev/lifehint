import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { enqueueJob } from "../src/server/queue";
import { scheduleDueJobs,scheduledRequestId } from "../src/worker/scheduler";

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const parsed=new URL(testUrl);if(!["localhost","127.0.0.1","[::1]"].includes(parsed.hostname)||parsed.port!=="55332"||parsed.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const owner=crypto.randomUUID(),demo=crypto.randomUUID();
beforeAll(async()=>{
  if(!testUrl)return;
  process.env.DATABASE_URL=testUrl;const db=getDb();
  await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${demo},'authenticated','authenticated',${demo+'@synthetic.test'})`;
  await db`insert into public.profiles(user_id,is_demo,time_zone) values(${owner},false,'Europe/Oslo'),(${demo},true,'Europe/Oslo')`;
  await db`insert into private.connections(user_id,provider,status) values(${owner},'garmin','connected'),(${demo},'garmin','connected')`;
});
afterAll(async()=>{
  if(!testUrl)return;
  const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${owner},${demo})`;
  for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
  await db`delete from auth.users where id in (${owner},${demo})`;await db.end();
});
async function finishGarmin(){
  const db=getDb();const jobs=await db`update private.jobs set status='succeeded',payload='{}' where user_id=${owner} and kind='sync_garmin' and status in ('queued','running') returning message_id`;
  for(const job of jobs)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
}
describe("scheduler request identity",()=>{
  it("is stable across restarts and separated by slot, owner and connection generation",()=>{
    const first=scheduledRequestId(owner,"sync_garmin:1","2026-10-24:00");
    expect(first).toBe(scheduledRequestId(owner,"sync_garmin:1","2026-10-24:00"));
    expect(new Set([first,scheduledRequestId(owner,"sync_garmin:1","2026-10-24:03"),scheduledRequestId(demo,"sync_garmin:1","2026-10-24:00"),scheduledRequestId(owner,"sync_garmin:2","2026-10-24:00")]).size).toBe(4);
  });
});
describe.skipIf(!testUrl)("three-hour Garmin scheduling in the isolated test database",()=>{
  it("deduplicates concurrent passes and a completed slot while allowing eight daily refreshes",async()=>{
    const db=getDb();
    for(let hour=0;hour<24;hour+=3){
      const now=new Date(`2026-10-24T${String(hour).padStart(2,"0")}:00:00Z`);
      await Promise.all([scheduleDueJobs(now),scheduleDueJobs(now)]);
      const jobs=await db`select account_generation,connection_generation from private.jobs where user_id=${owner} and kind='sync_garmin'`;
      expect(jobs).toHaveLength(hour/3+1);expect(jobs.every(job=>job.account_generation===1&&job.connection_generation===1)).toBe(true);
      await finishGarmin();await scheduleDueJobs(new Date(now.getTime()+60_000));
      expect(await db`select id from private.jobs where user_id=${owner} and kind='sync_garmin'`).toHaveLength(hour/3+1);
    }
    expect(await db`select id from private.jobs where user_id=${demo} and provider='garmin'`).toHaveLength(0);
    // Weather/insight cadence remains separate from the Garmin three-hour slots.
    expect(await db`select id from private.jobs where user_id=${owner} and kind='sync_weather'`).toHaveLength(1);
    await enqueueJob(owner,"sync_weather",{date:"2026-10-25",kind:"night"});
    await scheduleDueJobs(new Date("2026-10-24T22:00:00Z")); // Local midnight, previous date still queued.
    expect(await db`select payload->>'date' as date from private.jobs where user_id=${owner} and kind='sync_weather' and payload->>'kind' is null order by date`)
      .toEqual([{date:"2026-10-24"},{date:"2026-10-25"}]);
  });
  it("coalesces a pending chain across slot boundaries and resumes the next day",async()=>{
    const db=getDb();await finishGarmin();const before=await db`select id from private.jobs where user_id=${owner} and kind='sync_garmin'`;
    await scheduleDueJobs(new Date("2026-10-25T00:00:00Z"));
    await scheduleDueJobs(new Date("2026-10-25T03:00:00Z"));
    expect(await db`select id from private.jobs where user_id=${owner} and kind='sync_garmin'`).toHaveLength(before.length+1);
    await finishGarmin();await scheduleDueJobs(new Date("2026-10-25T03:01:00Z"));
    expect(await db`select id from private.jobs where user_id=${owner} and kind='sync_garmin'`).toHaveLength(before.length+2);
  });
  it("isolates a reconnected generation in the same slot and does not schedule disconnected providers",async()=>{
    const db=getDb();await finishGarmin();
    await db`update private.connections set generation=2 where user_id=${owner} and provider='garmin'`;
    await scheduleDueJobs(new Date("2026-10-25T03:02:00Z"));
    const current=await db`select account_generation,connection_generation from private.jobs where user_id=${owner} and kind='sync_garmin' and status='queued'`;
    expect(current).toEqual([{account_generation:1,connection_generation:2}]);
    await finishGarmin();await db`update private.connections set status='disconnected',generation=3 where user_id=${owner} and provider='garmin'`;
    await scheduleDueJobs(new Date("2026-10-25T06:00:00Z"));
    expect(await db`select id from private.jobs where user_id=${owner} and kind='sync_garmin' and status='queued'`).toHaveLength(0);
  });
});
