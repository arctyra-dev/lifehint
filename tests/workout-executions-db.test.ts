import {afterAll,beforeAll,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {assertTestDatabase} from "../scripts/local";
import {getDb} from "../src/server/db";
import {createWorkoutTemplate,archiveWorkoutTemplate,setActivityWorkout,getActivityWorkout} from "../src/server/workouts";
import {createWorkoutVersion} from "../src/server/workout-versions";
import * as executions from "../src/server/workout-executions";
const target=process.env.LIFEHINT_TEST_DATABASE_URL;
if(target)assertTestDatabase(target);
const owner=crypto.randomUUID(),other=crypto.randomUUID(),request=()=>crypto.randomUUID();
const input=(versionId:string)=>({versionId,observedAt:"2026-10-25T23:30:00Z",timeZone:"Europe/Oslo",notes:"Syntetisk merknad",exercises:[{exerciseIndex:0,weightKg:0}],activityId:null as string|null,requestId:request()});
const template=()=>createWorkoutTemplate(owner,{name:"Syntetisk gjennomføring",exercises:[{name:"Syntetisk A",description:"",sets:3},{name:"Syntetisk B",description:""}],requestId:request()});
beforeAll(async()=>{if(!target)return;process.env.DATABASE_URL=target;for(const id of [owner,other]){await getDb()`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await getDb()`insert into public.profiles(user_id,is_demo) values(${id},true)`;}});
afterAll(async()=>{if(target){await getDb()`delete from auth.users where id in (${owner},${other})`;await getDb().end();}});
describe.skipIf(!target)("manual executions in isolated LifeHint database",()=>{
  it("records independent actual values against one immutable snapshot with local dates",async()=>{
    const t=await template(),first=input(t.versionId),a=await executions.createWorkoutExecution(owner,t.id,first);
    const b=await executions.createWorkoutExecution(owner,t.id,{...input(t.versionId),exercises:[{exerciseIndex:1,weightKg:12.5,repetitions:7}]});
    expect(a).toMatchObject({versionId:t.versionId,versionNumber:1,localDate:"2026-10-26",exercises:[{exerciseIndex:0,weightKg:0}],revision:1,activityId:null});expect(a.id).not.toBe(b.id);
    expect(await executions.createWorkoutExecution(owner,t.id,first)).toEqual(a);
    const newer=await createWorkoutVersion(owner,t.id,{name:"Syntetisk ny plan",exercises:[{name:"Syntetisk erstattet",description:""}],expectedRevision:t.revision,requestId:request()});
    expect(newer.versionNumber).toBe(2);expect(await executions.getWorkoutExecution(owner,a.id)).toEqual(a);
    const latest=await executions.createWorkoutExecution(owner,t.id,{...input(newer.versionId),observedAt:"2026-10-26T00:30:00Z"});
    expect((await executions.listWorkoutExecutions(owner,t.id,{limit:1,versionId:t.versionId})).executions[0].versionId).toBe(t.versionId);
    expect((await executions.listWorkoutExecutions(owner,t.id,{limit:1,versionId:newer.versionId})).executions[0].id).toBe(latest.id);
    await expect(executions.listWorkoutExecutions(owner,t.id,{versionId:crypto.randomUUID()})).rejects.toMatchObject({status:404});
    const page=await executions.listWorkoutExecutions(owner,t.id,{limit:1});expect(page.executions).toHaveLength(1);expect(page.nextCursor).not.toBeNull();expect((await executions.listWorkoutExecutions(owner,t.id,{limit:1,cursor:page.nextCursor!})).executions).toHaveLength(1);
  });
  it("protects owner/version/index/observation/archive boundaries",async()=>{
    const t=await template(),v=input(t.versionId);
    await expect(executions.createWorkoutExecution(other,t.id,v)).rejects.toMatchObject({status:404});
    await expect(executions.createWorkoutExecution(owner,t.id,{...v,exercises:[{exerciseIndex:2}]})).rejects.toMatchObject({code:"INVALID_EXERCISE_INDEX"});
    await expect(executions.createWorkoutExecution(owner,t.id,{...v,observedAt:"2099-01-01T00:00:00Z"})).rejects.toMatchObject({code:"FUTURE_EXECUTION"});
    const a=await executions.createWorkoutExecution(owner,t.id,v);await archiveWorkoutTemplate(owner,t.id,{archived:true,expectedRevision:t.revision,requestId:request()});
    expect((await executions.getWorkoutExecution(owner,a.id)).id).toBe(a.id);await expect(executions.createWorkoutExecution(owner,t.id,{...v,requestId:request()})).rejects.toMatchObject({code:"TEMPLATE_ARCHIVED"});
    await expect(executions.getWorkoutExecution(other,a.id)).rejects.toMatchObject({status:404});
    const session=request();await getDb()`insert into auth.sessions(id,user_id) values(${session},${other})`;
    await getDb().begin(async tx=>{await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:other,role:"authenticated",aal:"aal2",session_id:session})},true)`;expect(await tx`select id from public.workout_executions where id=${a.id}`).toHaveLength(0);await expect(tx.savepoint(async s=>s`insert into public.workout_executions(user_id,template_id,version_id,observed_at,time_zone,local_date) values(${other},${t.id},${t.versionId},now(),'UTC',current_date)`)).rejects.toMatchObject({code:"42501"});});
  });
  it("audits edits, optimistic races, late retry and explicit soft deletion",async()=>{
    const t=await template(),a=await executions.createWorkoutExecution(owner,t.id,input(t.versionId)),edit={...input(t.versionId),expectedRevision:1,notes:"Syntetisk rettet",exercises:[{exerciseIndex:0,weightKg:42.5}]};
    const b=await executions.updateWorkoutExecution(owner,a.id,edit);expect(b).toMatchObject({revision:2,notes:"Syntetisk rettet",exercises:[{exerciseIndex:0,weightKg:42.5}]});
    expect(await executions.updateWorkoutExecution(owner,a.id,edit)).toEqual(b);
    await expect(executions.updateWorkoutExecution(owner,a.id,{...edit,requestId:request()})).rejects.toMatchObject({code:"REVISION_CONFLICT"});
    await expect(executions.updateWorkoutExecution(owner,a.id,{...edit,notes:"Changed"})).rejects.toMatchObject({code:"REQUEST_CONFLICT"});
    const deletion={expectedRevision:2,requestId:request()};expect(await executions.deleteWorkoutExecution(owner,a.id,deletion)).toMatchObject({id:a.id,deleted:true,revision:3});expect(await executions.deleteWorkoutExecution(owner,a.id,deletion)).toMatchObject({revision:3});
    await expect(executions.getWorkoutExecution(owner,a.id)).rejects.toMatchObject({status:404});expect((await executions.listWorkoutExecutions(owner,t.id)).executions).toEqual([]);
    const audit=await getDb()`select before_record,after_record from public.source_revisions where user_id=${owner} and record_table='workout_executions' and record_id=${a.id} order by known_at`;expect(audit).toHaveLength(2);expect(audit[0].before_record.exercises).toEqual([{exerciseIndex:0,weightKg:0}]);expect(audit[1].after_record.deleted_at).not.toBeNull();
  });
  it("upgrades and deduplicates Garmin links while retaining manual values on disconnect",async()=>{
    const t=await template(),db=getDb();
    const [activity]=await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},'2026-10-25T10:00:00Z','Syntetisk Garmin','strength_training',600,'{"provider":"garmin"}','garmin',${request()},'Europe/Oslo') returning id`;
    await setActivityWorkout(owner,activity.id,{templateId:t.id,expectedRevision:0,requestId:request()});
    const a=await executions.createWorkoutExecution(owner,t.id,{...input(t.versionId),activityId:activity.id});expect(a.activityId).toBe(activity.id);expect(await getActivityWorkout(owner,activity.id)).toMatchObject({executionId:a.id,versionId:t.versionId});
    await expect(executions.createWorkoutExecution(owner,t.id,{...input(t.versionId),activityId:activity.id})).rejects.toMatchObject({code:"ACTIVITY_ALREADY_EXECUTED"});
    await db.begin(async tx=>{await executions.eraseGarminExecutionReferencesTx(tx,owner);await tx`delete from public.activities where user_id=${owner} and source_provider='garmin'`;});
    expect(await executions.getWorkoutExecution(owner,a.id)).toMatchObject({activityId:null,exercises:[{exerciseIndex:0,weightKg:0}]});
    expect(await db`select request_id from private.request_receipts where user_id=${owner} and result->>'executionId'=${a.id}`).toHaveLength(0);
    const audits=await db`select before_record,after_record from public.source_revisions where user_id=${owner} and record_table='workout_executions'`;expect(JSON.stringify(audits)).not.toContain(activity.id);
  });
  it("rejects foreign references and invalid actual positions even for privileged writes",async()=>{
    const t=await template(),db=getDb(),a=await executions.createWorkoutExecution(owner,t.id,input(t.versionId));
    await expect(db`insert into public.workout_executions(user_id,template_id,version_id,observed_at,time_zone,local_date) values(${other},${t.id},${t.versionId},'2026-10-25T10:00Z','UTC','2026-10-25')`).rejects.toMatchObject({code:"23503"});
    for(const exercises of [[{exerciseIndex:2}],[{exerciseIndex:0},{exerciseIndex:0}],[{exerciseIndex:0,name:"Forged"}],[{exerciseIndex:0,weightKg:-1}],[{exerciseIndex:0,dropset:{steps:[{weightKg:null}]}}]])await expect(db`update public.workout_executions set exercises=${db.json(exercises)} where id=${a.id}`).rejects.toMatchObject({code:"23514"});
    await expect(db`update public.workout_executions set version_id=${crypto.randomUUID()} where id=${a.id}`).rejects.toMatchObject({code:"42501"});
    const [actual]=await db`select local_date::text,exercises from public.workout_executions where id=${a.id}`;expect(actual).toEqual({local_date:"2026-10-26",exercises:[{exerciseIndex:0,weightKg:0}]});
  });
  it("detaches through an audited revision and resolves concurrent edits without lost changes",async()=>{
    const t=await template(),db=getDb();const [activity]=await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},'2026-10-25T10:00:00Z','Syntetisk frakobling','strength_training',600,'{"provider":"garmin"}','garmin',${request()},'Europe/Oslo') returning id`;
    const a=await executions.createWorkoutExecution(owner,t.id,{...input(t.versionId),activityId:activity.id});
    const detached=await executions.updateWorkoutExecution(owner,a.id,{...input(t.versionId),expectedRevision:1});expect(detached).toMatchObject({activityId:null,revision:2});expect(await getActivityWorkout(owner,activity.id)).toMatchObject({templateId:null});
    const races=await Promise.allSettled(["Syntetisk rettelse A","Syntetisk rettelse B"].map(notes=>executions.updateWorkoutExecution(owner,a.id,{...input(t.versionId),expectedRevision:2,notes})));
    expect(races.filter(r=>r.status==="fulfilled")).toHaveLength(1);expect(races.find(r=>r.status==="rejected")).toMatchObject({reason:{code:"REVISION_CONFLICT"}});
    expect((await executions.getWorkoutExecution(owner,a.id)).revision).toBe(3);
  });
  it("clears an activity-side execution association as one link revision",async()=>{
    const t=await template(),db=getDb();const [activity]=await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},'2026-10-25T10:00:00Z','Syntetisk aktivitetsvalg','strength_training',600,'{"provider":"garmin"}','garmin',${request()},'Europe/Oslo') returning id`;
    const a=await executions.createWorkoutExecution(owner,t.id,{...input(t.versionId),activityId:activity.id}),link=await getActivityWorkout(owner,activity.id);
    const cleared=await setActivityWorkout(owner,activity.id,{templateId:null,expectedRevision:link.revision,requestId:request()});
    expect(cleared).toMatchObject({templateId:null,revision:link.revision+1});expect(cleared).not.toHaveProperty("executionId");
    expect(await executions.getWorkoutExecution(owner,a.id)).toMatchObject({activityId:null,revision:2});
  });
});
