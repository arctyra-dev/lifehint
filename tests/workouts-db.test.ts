import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { assertTestDatabase } from "../scripts/local";
import { getDb } from "../src/server/db";
import { createWorkoutTemplate, listWorkoutTemplates, getWorkoutTemplate, archiveWorkoutTemplate, setActivityWorkout, getActivityWorkout } from "../src/server/workouts";
import { disconnectGarmin } from "../src/server/connections";
import { exportAccount } from "../src/server/account";
import { persistGarminTx } from "../src/worker/persistence";
import { emptySync } from "../src/integrations/types";

const target = process.env.LIFEHINT_TEST_DATABASE_URL;
if (target) assertTestDatabase(target);
const owner = crypto.randomUUID(), other = crypto.randomUUID();
let activityId: string, secondId: string, foreignId: string, manualId: string;
beforeAll(async () => {
  if (!target) return;
  process.env.DATABASE_URL = target;
  const db = getDb();
  await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${other},'authenticated','authenticated',${other+'@synthetic.test'})`;
  await db`insert into public.profiles(user_id,is_demo) values(${owner},true),(${other},true)`;
  async function activity(user: string, provider: string) {
    const [row] = await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone) values(${user},'2026-10-01T10:00:00Z','Syntetisk aktivitet','strength_training',1200,${db.json({provider})},${provider},${crypto.randomUUID()},'Europe/Oslo') returning id`;
    return row.id as string;
  }
  activityId = await activity(owner, 'garmin'); secondId = await activity(owner, 'garmin'); foreignId = await activity(other, 'garmin'); manualId = await activity(owner, 'manual');
});
afterAll(async () => { if (target) { const db=getDb(); await db`delete from auth.users where id in (${owner},${other})`; await db.end(); } });
const input = (name: string) => ({name, exercises:[{name:'Syntetisk øvelse',description:'Valgfri syntetisk tekst'}], requestId:crypto.randomUUID()});
describe.skipIf(!target)("workouts in the isolated LifeHint database", () => {
  it("creates immutable templates idempotently and isolates ownership and browser access", async () => {
    const payload=input('Syntetisk A'), a=await createWorkoutTemplate(owner,payload);
    expect(await createWorkoutTemplate(owner,payload)).toMatchObject({id:a.id,executionCount:0});
    await expect(createWorkoutTemplate(owner,{...payload,name:'Annet'})).rejects.toMatchObject({status:409});
    await expect(getWorkoutTemplate(other,a.id)).rejects.toMatchObject({status:404});
    const db=getDb();
    await expect(db`update public.workout_templates set name='Endret' where user_id=${owner} and id=${a.id}`).rejects.toThrow();
    await expect(db`update public.workout_templates set exercises='[]' where user_id=${owner} and id=${a.id}`).rejects.toThrow();
    const visible=await db.begin(async tx=>{await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:other,role:'authenticated',aal:'aal2'})},true)`;return tx`select id from public.workout_templates where id=${a.id}`;});
    expect(visible).toHaveLength(0);
    expect(await listWorkoutTemplates(other)).toHaveLength(0);
    const session=crypto.randomUUID();await db`insert into auth.sessions(id,user_id) values(${session},${owner})`;
    async function browserRows(sub:string,aal:string,liveSession:string,table:string){return db.begin(async tx=>{await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub,role:'authenticated',aal,session_id:liveSession})},true)`;return tx`select id from ${tx('public.'+table)} where user_id=${owner}`;});}
    expect((await browserRows(owner,'aal1',session,'workout_templates')).length).toBeGreaterThan(0);
    expect(await browserRows(other,'aal2',session,'workout_templates')).toHaveLength(0);
    expect(await browserRows(owner,'aal2',crypto.randomUUID(),'workout_templates')).toHaveLength(0);
    await db`insert into auth.mfa_factors(id,user_id,friendly_name,factor_type,status,secret,created_at,updated_at) values(${crypto.randomUUID()},${owner},'Syntetisk MFA','totp','verified','synthetic',now(),now())`;
    expect(await browserRows(owner,'aal1',session,'workout_templates')).toHaveLength(0);
    expect((await browserRows(owner,'aal2',session,'workout_templates')).length).toBeGreaterThan(0);
    await db.begin(async tx=>{
      await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:owner,role:'authenticated',aal:'aal2',session_id:session})},true)`;
      for(const table of ['workout_templates','activity_workout_links']){
        await expect(tx.savepoint(s=>s`delete from ${s('public.'+table)} where user_id=${owner}`)).rejects.toMatchObject({code:'42501'});
        await expect(tx.savepoint(s=>s`update ${s('public.'+table)} set revision=revision+1 where user_id=${owner}`)).rejects.toMatchObject({code:'42501'});
      }
      await expect(tx.savepoint(s=>s`insert into public.workout_templates(user_id,name,exercises) values(${owner},'Syntetisk','[{"name":"Syntetisk"}]')`)).rejects.toMatchObject({code:'42501'});
      await expect(tx.savepoint(s=>s`insert into public.activity_workout_links(user_id,activity_id) values(${owner},${activityId})`)).rejects.toMatchObject({code:'42501'});
    });
    await db.begin(async tx=>{await tx`set local role anon`;for(const table of ['workout_templates','activity_workout_links'])await expect(tx.savepoint(s=>s`select id from ${s('public.'+table)}`)).rejects.toMatchObject({code:'42501'});});
    await db`delete from auth.mfa_factors where user_id=${owner}`;
  });
  it("counts current distinct activities, switches atomically, preserves tombstone revisions and rejects stale retries", async () => {
    const a=await createWorkoutTemplate(owner,input('Syntetisk telling A')), b=await createWorkoutTemplate(owner,input('Syntetisk telling B'));
    const first={templateId:a.id,expectedRevision:0,requestId:crypto.randomUUID()};
    const linked=await setActivityWorkout(owner,activityId,first); expect(linked).toMatchObject({templateId:a.id,revision:1});
    expect(await setActivityWorkout(owner,activityId,first)).toMatchObject({revision:1});
    await setActivityWorkout(owner,secondId,{templateId:a.id,expectedRevision:0,requestId:crypto.randomUUID()});
    expect((await getWorkoutTemplate(owner,a.id)).template.executionCount).toBe(2);
    const switched=await setActivityWorkout(owner,activityId,{templateId:b.id,expectedRevision:1,requestId:crypto.randomUUID()});
    expect(switched.revision).toBe(2);
    expect(await setActivityWorkout(owner,activityId,first)).toMatchObject({templateId:b.id,revision:2});
    expect((await getWorkoutTemplate(owner,a.id)).template.executionCount).toBe(1);
    expect((await getWorkoutTemplate(owner,b.id)).template.executionCount).toBe(1);
    const unlinked=await setActivityWorkout(owner,activityId,{templateId:null,expectedRevision:2,requestId:crypto.randomUUID()});
    expect(unlinked).toMatchObject({templateId:null,revision:3});
    await expect(setActivityWorkout(owner,activityId,{templateId:a.id,expectedRevision:0,requestId:crypto.randomUUID()})).rejects.toMatchObject({status:409});
    expect((await getWorkoutTemplate(owner,b.id)).template.executionCount).toBe(0);
    const history=await getDb()`select before_record,after_record from public.source_revisions where user_id=${owner} and record_table='activity_workout_links' and record_id in (select id from public.activity_workout_links where user_id=${owner} and activity_id=${activityId}) order by known_at`;
    expect(history).toHaveLength(2); expect(history.at(-1)?.after_record.template_id).toBeNull();
    const page=await getWorkoutTemplate(owner,a.id,{limit:1});expect(page.activities).toHaveLength(1);expect(page.activities[0]).toMatchObject({id:secondId,localDate:'2026-10-01',timeZone:'Europe/Oslo'});
  });
  it("rejects foreign templates/activities, non-Garmin activities, archived new links and conflicting editors", async () => {
    const a=await createWorkoutTemplate(owner,input('Syntetisk arkiv')), foreign=await createWorkoutTemplate(other,input('Syntetisk annen eier'));
    for(const [user,act,template,status] of [[owner,foreignId,a.id,404],[owner,manualId,a.id,400],[owner,activityId,foreign.id,404],[other,activityId,foreign.id,404]] as const) await expect(setActivityWorkout(user,act,{templateId:template,expectedRevision:0,requestId:crypto.randomUUID()})).rejects.toMatchObject({status});
    const results=await Promise.allSettled([a.id,foreign.id].map(templateId=>setActivityWorkout(owner,activityId,{templateId,expectedRevision:3,requestId:crypto.randomUUID()})));
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    const archived=await archiveWorkoutTemplate(owner,a.id,{archived:true,expectedRevision:1,requestId:crypto.randomUUID()});
    expect(archived.archived).toBe(true); expect((await getWorkoutTemplate(owner,a.id)).template.executionCount).toBe(1);
    await expect(setActivityWorkout(owner,secondId,{templateId:a.id,expectedRevision:1,requestId:crypto.randomUUID()})).rejects.toMatchObject({status:400});
    await archiveWorkoutTemplate(owner,a.id,{archived:false,expectedRevision:archived.revision,requestId:crypto.randomUUID()});
    await setActivityWorkout(owner,activityId,{templateId:null,expectedRevision:4,requestId:crypto.randomUUID()});
    const b=await createWorkoutTemplate(owner,input('Syntetisk konkurranse'));
    const concurrent=await Promise.allSettled([a.id,b.id].map(templateId=>setActivityWorkout(owner,activityId,{templateId,expectedRevision:5,requestId:crypto.randomUUID()})));
    expect(concurrent.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(concurrent.find(r=>r.status==='rejected')).toMatchObject({reason:{status:409}});
    const db=getDb();await expect(db`insert into public.activity_workout_links(user_id,activity_id,template_id,version_id,version_origin) values(${owner},${foreignId},${a.id},${a.versionId},'selected')`).rejects.toMatchObject({code:'23503'});
  });
  it("preserves links on normal Garmin UPSERT, exports and erases source references on explicit Garmin deletion", async () => {
    const a=await createWorkoutTemplate(owner,input('Syntetisk import'));
    await setActivityWorkout(owner,secondId,{templateId:a.id,expectedRevision:1,requestId:crypto.randomUUID()});
    const beforeLink=await getActivityWorkout(owner,secondId);
    const beforeCount=(await getWorkoutTemplate(owner,a.id)).template.executionCount;expect(beforeCount).toBe(1);
    const [activity]=await getDb()`select * from public.activities where user_id=${owner} and id=${secondId}`;
    const result=emptySync();result.activities.push({id:'synthetic',name:activity.name,type:activity.type,startAt:new Date(activity.start_at).toISOString(),durationSeconds:activity.duration_seconds,distanceMeters:null,source:{provider:'garmin',externalId:activity.external_id}});
    await getDb().begin(tx=>persistGarminTx(tx,owner,result,'Europe/Oslo'));
    expect(await getActivityWorkout(owner,secondId)).toEqual(beforeLink);
    expect((await getWorkoutTemplate(owner,a.id)).template.executionCount).toBe(beforeCount);
    const exported=await exportAccount(owner);expect(exported).toHaveProperty('workout_templates');expect(exported).toHaveProperty('activity_workout_links');
    await disconnectGarmin(owner,false);expect((await getDb()`select id from public.activity_workout_links where user_id=${owner}`).length).toBeGreaterThan(0);
    await disconnectGarmin(owner,true);
    expect(await getDb()`select id from public.activity_workout_links where user_id=${owner}`).toHaveLength(0);
    expect(await getDb()`select id from public.source_revisions where user_id=${owner} and record_table='activity_workout_links'`).toHaveLength(0);
    expect(await getDb()`select request_id from private.request_receipts where user_id=${owner} and operation like 'workout:link:%'`).toHaveLength(0);
    expect((await listWorkoutTemplates(owner)).every(t=>t.executionCount===0)).toBe(true);
  });
  it("pages activities with a stable tie break and includes historical links in owner RLS",async()=>{
    const a=await createWorkoutTemplate(owner,input('Syntetisk sideinndeling')),db=getDb();
    const ids:string[]=[];
    for(let i=0;i<2;i++){
      const [row]=await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},'2026-10-24T23:30:00Z','Syntetisk side','other',300,'{"provider":"garmin"}','garmin',${crypto.randomUUID()},'Europe/Oslo') returning id`;
      ids.push(row.id);await setActivityWorkout(owner,row.id,{templateId:a.id,expectedRevision:0,requestId:crypto.randomUUID()});
    }
    const first=await getWorkoutTemplate(owner,a.id,{limit:1});expect(first.template.executionCount).toBe(2);expect(first.activities[0].localDate).toBe('2026-10-25');expect(first.nextCursor).not.toBeNull();
    const second=await getWorkoutTemplate(owner,a.id,{limit:1,cursor:first.nextCursor!});expect(second.nextCursor).toBeNull();expect(new Set([first.activities[0].id,second.activities[0].id])).toEqual(new Set(ids));
    await expect(getWorkoutTemplate(owner,a.id,{cursor:'invalid'})).rejects.toMatchObject({status:400});
    const [session]=await db`select id from auth.sessions where user_id=${owner} limit 1`;
    const rows=await db.begin(async tx=>{await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:owner,role:'authenticated',aal:'aal2',session_id:session.id})},true)`;return tx`select id from public.activity_workout_links where user_id=${owner}`;});expect(rows).toHaveLength(2);
    const hidden=await db.begin(async tx=>{await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:other,role:'authenticated',aal:'aal2',session_id:session.id})},true)`;return tx`select id from public.activity_workout_links where user_id=${owner}`;});expect(hidden).toHaveLength(0);
  });
});
