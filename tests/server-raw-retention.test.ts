import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { assertTestDatabase } from "../scripts/local";
const url=process.env.LIFEHINT_TEST_DATABASE_URL;if(url)assertTestDatabase(url);
const userId=crypto.randomUUID();
beforeAll(async()=>{if(!url)return;process.env.DATABASE_URL=url;await getDb()`insert into auth.users(id,aud,role,email) values(${userId},'authenticated','authenticated',${userId+'@synthetic.test'})`;await getDb()`insert into public.profiles(user_id,is_demo) values(${userId},true)`;});
afterAll(async()=>{if(!url)return;await getDb()`delete from auth.users where id=${userId}`;await getDb().end();});
describe.skipIf(!url)("source dependencies and independent audio retention",()=>{
 it("audits raw-only revisions without superseding unrelated normalized insight inputs",async()=>{
  const db=getDb();
  const [raw]=await db`insert into public.raw_records(user_id,source_provider,external_id,data) values(${userId},'garmin','synthetic-raw','{"metadata":1}') returning id`;
  for(const date of ['2026-09-01','2026-10-20'])await db`insert into public.insight_snapshots(user_id,date,data,input_version,version) values(${userId},${date},'{"synthetic":true}','synthetic',1)`;
  await db`update public.raw_records set data='{"metadata":2}' where user_id=${userId} and id=${raw.id}`;
  expect((await db`select superseded from public.insight_snapshots where user_id=${userId}`).every(row=>!row.superseded)).toBe(true);
  expect(await db`select id from public.source_revisions where user_id=${userId} and record_table='raw_records'`).toHaveLength(1);
  const [metric]=await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone) values(${userId},'2026-10-01','steps',100,'steps','{"provider":"garmin"}','garmin','synthetic-metric','Europe/Oslo') returning id`;
  await db`update public.daily_metrics set value=200 where user_id=${userId} and id=${metric.id}`;
  const rows=await db`select date::text,superseded from public.insight_snapshots where user_id=${userId} order by date`;
  expect(rows.map(row=>row.superseded)).toEqual([false,true]);
 });
 it("has a database-owned five-minute expiry job within the 24-hour margin",async()=>{
  const db=getDb();const [capture]=await db`insert into public.captures(user_id,date,kind,request_id) values(${userId},'2026-10-01','day',${crypto.randomUUID()}) returning id`;
  const [audio]=await db`insert into private.capture_audio(user_id,capture_id,bytes,mime_type) values(${userId},${capture.id},${Buffer.from('synthetic')},'audio/webm') returning extract(epoch from(expires_at-created_at)) as seconds`;
  expect(Number(audio.seconds)).toBeLessThanOrEqual(86100);
  const [job]=await db`select command,schedule,active from cron.job where jobname='lifehint-temporary-audio-retention'`;
  expect(job).toMatchObject({schedule:'*/5 * * * *',active:true});
  expect(job.command).toBe('delete from private.capture_audio where expires_at <= now()');
  await db`update private.capture_audio set expires_at=now()-interval '1 second' where user_id=${userId}`;
  await db.unsafe(job.command);
  expect(await db`select id from private.capture_audio where user_id=${userId}`).toHaveLength(0);
 });
});
