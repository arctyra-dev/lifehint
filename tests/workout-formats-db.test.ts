import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
import { assertTestDatabase } from "../scripts/local";
import { getDb } from "../src/server/db";
import { createWorkoutTemplate, getWorkoutTemplate, listWorkoutTemplates, createWorkoutProgram, setWorkoutTemplateProgram, updateWorkoutProgram, archiveWorkoutTemplate, setActivityWorkout, getActivityWorkout } from "../src/server/workouts";
import { exportAccount } from "../src/server/account";
import { reconciliationDataHash } from "../src/lib/reconciliation-hash";

const target=process.env.LIFEHINT_TEST_DATABASE_URL;
if(target)assertTestDatabase(target);
const owner=crypto.randomUUID(),other=crypto.randomUUID();
const request=()=>crypto.randomUUID();
const ordinary=()=>({name:"Syntetisk uendret økt",exercises:[{name:"Syntetisk tekstøvelse",description:"3 x tekst uten konvertering"}],requestId:request()});
beforeAll(async()=>{
  if(!target)return;
  process.env.DATABASE_URL=target;
  const db=getDb();
  for(const id of [owner,other]){await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;}
});
afterAll(async()=>{if(target){const db=getDb();await db`delete from auth.users where id in (${owner},${other})`;await db.end();}});

describe.skipIf(!target)("immutable session formats in isolated LifeHint DB",()=>{
  it("stores and projects explicit formats and to-failure without inventing optional values",async()=>{
    const formats=[{type:"standard"},{type:"amrap"},{type:"amrap",durationSeconds:600},{type:"intervals"},{type:"intervals",workSeconds:30,restSeconds:0,rounds:3}] as const;
    for(const format of formats){
      const input={...ordinary(),format,exercises:[{name:"Syntetisk formatøvelse",description:"Behold fri tekst",repetitionMode:"to_failure" as const,dropset:{steps:[{weightKg:12.5,repetitions:8},{}]}}]};
      const created=await createWorkoutTemplate(owner,input);
      expect(created).toMatchObject({format,exercises:input.exercises});
      expect(await createWorkoutTemplate(owner,input)).toEqual(created);
      expect((await getWorkoutTemplate(owner,created.id)).template.format).toEqual(format);
      expect((await listWorkoutTemplates(owner)).find(t=>t.id===created.id)?.format).toEqual(format);
      const exported=(await exportAccount(owner)).workout_templates as {id:string;format:unknown;exercises:unknown[]}[];
      expect(exported.find(t=>t.id===created.id)).toMatchObject({format,exercises:input.exercises});
      await expect(createWorkoutTemplate(owner,{...input,format:{type:"amrap",durationSeconds:700}})).rejects.toMatchObject({status:409});
      await expect(getWorkoutTemplate(other,created.id)).rejects.toMatchObject({status:404});
    }
  });
  it("keeps absent format absent, old receipt fingerprints and legacy content hashes unchanged",async()=>{
    const input=ordinary(),created=await createWorkoutTemplate(owner,input),db=getDb();
    expect(created).not.toHaveProperty("format");
    expect((await getWorkoutTemplate(owner,created.id)).template).not.toHaveProperty("format");
    expect((await listWorkoutTemplates(owner)).find(t=>t.id===created.id)).not.toHaveProperty("format");
    const [row]=await db`select name,exercises,format from public.workout_templates where user_id=${owner} and id=${created.id}`;
    expect(row.format).toBeNull();expect(row.exercises).toEqual(input.exercises);
    expect(reconciliationDataHash({name:row.name,exercises:row.exercises})).toBe(reconciliationDataHash({name:input.name,exercises:input.exercises}));
    const [receipt]=await db`select result from private.request_receipts where user_id=${owner} and request_id=${input.requestId}`;
    expect(receipt.result.fingerprint).toBe(createHash("sha256").update(JSON.stringify(input)).digest("hex"));
    expect(await createWorkoutTemplate(owner,input)).toEqual(created);
    await expect(db`update public.workout_templates set format='{"type":"standard"}' where id=${created.id}`).rejects.toMatchObject({code:"42501"});
  });
  it("protects format snapshots while keeping program, archive and activity audit branches working",async()=>{
    const program=await createWorkoutProgram(owner,{name:"Syntetisk formatprogram",requestId:request()});
    const format={type:"intervals" as const,workSeconds:40,restSeconds:20,rounds:4};
    const created=await createWorkoutTemplate(owner,{...ordinary(),format});
    const db=getDb(),[before]=await db`select * from public.workout_templates where id=${created.id}`;
    await db`insert into public.insight_snapshots(user_id,date,data,input_version) values(${owner},'2026-10-01','{"title":"Syntetisk format","inputs":{"unknown":null}}','synthetic-format-test')`;
    const snapshots=await db`select * from public.insight_snapshots where user_id=${owner}`;
    await expect(db`update public.workout_templates set format='{"type":"amrap","durationSeconds":600}' where id=${created.id}`).rejects.toMatchObject({code:"42501"});
    await expect(db`update public.workout_templates set format=null where id=${created.id}`).rejects.toMatchObject({code:"42501"});
    await expect(db`update public.workout_templates set exercises='[{"name":"Changed"}]' where id=${created.id}`).rejects.toMatchObject({code:"42501"});
    await expect(db`update public.workout_templates set name='Changed' where id=${created.id}`).rejects.toMatchObject({code:"42501"});
    expect(await setWorkoutTemplateProgram(owner,created.id,{programId:program.id,expectedRevision:1,requestId:request()})).toMatchObject({format,programId:program.id,revision:2});
    expect(await archiveWorkoutTemplate(owner,created.id,{archived:true,expectedRevision:2,requestId:request()})).toMatchObject({format,revision:3});
    expect(await archiveWorkoutTemplate(owner,created.id,{archived:false,expectedRevision:3,requestId:request()})).toMatchObject({format,revision:4});
    const [activity]=await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},'2026-10-01T10:00:00Z','Syntetisk formataktivitet','strength_training',600,'{"provider":"garmin"}','garmin',${request()},'Europe/Oslo') returning id`;
    expect(await setActivityWorkout(owner,activity.id,{templateId:created.id,expectedRevision:0,requestId:request()})).toMatchObject({templateId:created.id,revision:1});
    await updateWorkoutProgram(owner,program.id,{name:"Syntetisk arkivert",archived:true,expectedRevision:1,requestId:request()});
    expect(await getActivityWorkout(owner,activity.id)).toMatchObject({archived:true,revision:1});
    expect(await setActivityWorkout(owner,activity.id,{templateId:null,expectedRevision:1,requestId:request()})).toMatchObject({templateId:null,revision:2});
    const [after]=await db`select * from public.workout_templates where id=${created.id}`;
    expect({name:after.name,exercises:after.exercises,format:after.format,createdAt:after.created_at}).toEqual({name:before.name,exercises:before.exercises,format:before.format,createdAt:before.created_at});
    const revisions=await db`select before_record,after_record from public.source_revisions where user_id=${owner} and record_table='workout_templates' and record_id=${created.id} order by known_at`;
    expect(revisions).toHaveLength(3);for(const revision of revisions){expect(revision.before_record.format).toEqual(format);expect(revision.after_record.format).toEqual(format);}
    expect(await db`select * from public.insight_snapshots where user_id=${owner}`).toEqual(snapshots);
  });
});
