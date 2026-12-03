import {afterAll,beforeAll,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {assertTestDatabase} from "../scripts/local";
import {getDb} from "../src/server/db";
import {createWorkoutTemplate,getWorkoutTemplate,setWorkoutExerciseOrder,createWorkoutProgram,setWorkoutTemplateProgram,updateWorkoutProgram,archiveWorkoutTemplate,setActivityWorkout,getActivityWorkout} from "../src/server/workouts";
const target=process.env.LIFEHINT_TEST_DATABASE_URL;if(target)assertTestDatabase(target);
const owner=crypto.randomUUID(),other=crypto.randomUUID(),request=()=>crypto.randomUUID();
beforeAll(async()=>{if(!target)return;process.env.DATABASE_URL=target;const db=getDb();for(const id of [owner,other]){await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;}});
afterAll(async()=>{if(target){const db=getDb();await db`delete from auth.users where id in (${owner},${other})`;await db.end();}});
describe.skipIf(!target)("immutable owner scoped workout versions",()=>{
  it("creates version one without changing the initial metadata revision",async()=>{
    const template=await createWorkoutTemplate(owner,{name:"Syntetisk",exercises:[{name:"A",description:""}],requestId:request()});
    expect(template).toMatchObject({versionNumber:1,revision:1});
    expect(template).toHaveProperty("versionId",expect.any(String));
    const versions=await getDb()`select * from public.workout_versions where user_id=${owner} and template_id=${template.id}`;
    expect(versions).toHaveLength(1);
  });
  it("keeps original and historical content, canonical no-op, order snapshots and stale retry guards",async()=>{
    const {createWorkoutVersion,listWorkoutVersions}=await import("../src/server/workout-versions");
    const a=await createWorkoutTemplate(owner,{name:"Original",exercises:[{name:"A",description:""},{name:"B",description:""}],requestId:request()});
    const payload={name:"Ny",exercises:[{name:"C",description:"",weightKg:0},{name:"D",description:"",weightKg:12.5}],expectedRevision:a.revision,requestId:request()};
    const b=await createWorkoutVersion(owner,a.id,payload);
    expect(b).toMatchObject({name:"Ny",versionNumber:2,revision:2});
    expect((await getWorkoutTemplate(owner,a.id,{version:a.versionId})).template).toMatchObject({name:"Original",versionNumber:1});
    expect((await getWorkoutTemplate(owner,a.id,{version:"original"})).template).toMatchObject({name:"Original",exercises:[{name:"A"},{name:"B"}]});
    const noOp=await createWorkoutVersion(owner,a.id,{...payload,expectedRevision:b.revision,requestId:request()});expect(noOp.versionId).toBe(b.versionId);expect(noOp.revision).toBe(2);
    const ordered=await setWorkoutExerciseOrder(owner,a.id,{exerciseOrder:[1,0],expectedRevision:b.revision,requestId:request()});expect(ordered).toMatchObject({versionNumber:3,revision:3,exerciseOrder:[1,0]});
    const unchangedVisible=await createWorkoutVersion(owner,a.id,{...payload,exercises:[payload.exercises[1],payload.exercises[0]],expectedRevision:ordered.revision,requestId:request()});expect(unchangedVisible).toMatchObject({versionId:ordered.versionId,versionNumber:3,revision:3});
    expect(await createWorkoutVersion(owner,a.id,payload)).toMatchObject({versionNumber:3});
    await expect(createWorkoutVersion(owner,a.id,{...payload,requestId:request()})).rejects.toMatchObject({status:409});
    const page=await listWorkoutVersions(owner,a.id,{limit:2});expect(page.versions.map(v=>v.version)).toEqual([3,2]);expect(page.nextCursor).toEqual(expect.any(String));
    expect((await listWorkoutVersions(owner,a.id,{limit:2,cursor:page.nextCursor!})).versions.map(v=>v.version)).toEqual([1]);
    const [raw]=await getDb()`select name,exercises from public.workout_templates where id=${a.id}`;expect(raw).toMatchObject({name:"Original",exercises:[{name:"A"},{name:"B"}]});
    await expect(getDb()`update public.workout_versions set name='Falsk' where id=${b.versionId}`).rejects.toMatchObject({code:"42501"});
    await expect(createWorkoutVersion(other,a.id,{...payload,requestId:request()})).rejects.toMatchObject({status:404});
  });
  it("snapshots program membership and exact heads transactionally and keeps archive separate",async()=>{
    const {createWorkoutVersion,listWorkoutProgramVersions}=await import("../src/server/workout-versions");
    const p=await createWorkoutProgram(owner,{name:"Syntetisk program",requestId:request()});
    const a=await createWorkoutTemplate(owner,{name:"Medlem",exercises:[{name:"A",description:""}],programId:p.id,requestId:request()});
    const b=await createWorkoutVersion(owner,a.id,{name:"Medlem 2",exercises:a.exercises,expectedRevision:1,requestId:request()});
    let history=await listWorkoutProgramVersions(owner,p.id);expect(history.versions[0].members).toMatchObject([{templateId:a.id,versionId:b.versionId,versionNumber:2}]);
    const renamed=await updateWorkoutProgram(owner,p.id,{name:"Nytt navn",expectedRevision:p.revision,requestId:request()});
    await updateWorkoutProgram(owner,p.id,{archived:true,expectedRevision:renamed.revision,requestId:request()});
    history=await listWorkoutProgramVersions(owner,p.id);expect(history.versions.map(v=>v.name)).toEqual(["Nytt navn","Syntetisk program","Syntetisk program","Syntetisk program"]);
    await expect(createWorkoutVersion(owner,a.id,{name:"Blocked",exercises:a.exercises,expectedRevision:b.revision,requestId:request()})).rejects.toMatchObject({status:400});
    await updateWorkoutProgram(owner,p.id,{archived:false,expectedRevision:renamed.revision+1,requestId:request()});
    const q=await createWorkoutProgram(owner,{name:"Annet",requestId:request()});await setWorkoutTemplateProgram(owner,a.id,{programId:q.id,expectedRevision:b.revision,requestId:request()});
    expect((await listWorkoutProgramVersions(owner,p.id)).versions[0].members).toEqual([]);expect((await listWorkoutProgramVersions(owner,q.id)).versions[0].members).toMatchObject([{versionId:b.versionId}]);
    const archived=await archiveWorkoutTemplate(owner,a.id,{archived:true,expectedRevision:b.revision+1,requestId:request()});expect(archived.versionId).toBe(b.versionId);
  });
  it("treats editor display order as desired content, including an intentional return to original order",async()=>{
    const {createWorkoutVersion}=await import("../src/server/workout-versions");
    const a=await createWorkoutTemplate(owner,{name:"Syntetisk ordensretur",exercises:[{name:"A",description:""},{name:"B",description:""}],requestId:request()});
    const b=await setWorkoutExerciseOrder(owner,a.id,{exerciseOrder:[1,0],expectedRevision:1,requestId:request()});
    const c=await createWorkoutVersion(owner,a.id,{name:a.name,exercises:a.exercises,expectedRevision:b.revision,requestId:request()});
    expect(c.versionNumber).toBe(3);expect(c).not.toHaveProperty("exerciseOrder");expect(c.exercises.map(e=>e.name)).toEqual(["A","B"]);
  });
  it("preserves validated original whitespace and recognizes an unchanged explicit standard format",async()=>{
    const {createWorkoutVersion}=await import("../src/server/workout-versions");
    const db=getDb();const [row]=await db`insert into public.workout_templates(user_id,name,exercises,format) values(${owner},' Syntetisk råtekst ', '[{"name":" A ","description":"  original\\nlinje  "}]','{"type":"standard"}') returning id`;
    const a=(await getWorkoutTemplate(owner,row.id)).template;
    const same=await createWorkoutVersion(owner,a.id,{name:a.name,exercises:a.exercises,format:a.format,expectedRevision:1,requestId:request()});
    expect(same.versionId).toBe(a.versionId);expect(same.exercises[0].description).toBe("  original\nlinje  ");
  });
  it("blocks direct snapshot mutation and cross-owner references while allowing only owned browser reads",async()=>{
    const {listWorkoutVersions,listWorkoutProgramVersions}=await import("../src/server/workout-versions");const db=getDb();
    const p=await createWorkoutProgram(owner,{name:"Syntetisk RLS",requestId:request()});
    const a=await createWorkoutTemplate(owner,{name:"RLS økt",exercises:[{name:"A",description:""}],programId:p.id,requestId:request()});
    const foreign=await createWorkoutTemplate(other,{name:"Annen eier",exercises:[{name:"B",description:""}],requestId:request()});
    await expect(db`delete from public.workout_templates where user_id=${other} and id=${foreign.id}`).rejects.toMatchObject({code:"42501"});
    const history=await listWorkoutProgramVersions(owner,p.id),snapshot=history.versions[0];
    await expect(db`update public.workout_templates set current_version_id=${foreign.versionId} where user_id=${owner} and id=${a.id}`).rejects.toMatchObject({code:"23503"});
    for(const [table,id,column] of [["workout_versions",a.versionId,"id"],["workout_program_versions",snapshot.id,"id"],["workout_program_version_members",snapshot.id,"program_version_id"]]){
      await expect(db`delete from ${db('public.'+table)} where ${db(column)}=${id}`).rejects.toMatchObject({code:"42501"});
      await expect(db`update ${db('public.'+table)} set user_id=${other} where ${db(column)}=${id}`).rejects.toMatchObject({code:"42501"});
    }
    await expect(listWorkoutVersions(other,a.id)).rejects.toMatchObject({status:404});await expect(listWorkoutProgramVersions(other,p.id)).rejects.toMatchObject({status:404});
    const session=request();await db`insert into auth.sessions(id,user_id) values(${session},${owner})`;
    for(const sub of [owner,other])await db.begin(async tx=>{
      await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub,role:"authenticated",aal:"aal2",session_id:session})},true)`;
      for(const table of ["workout_versions","workout_program_versions","workout_program_version_members"]){const rows=await tx`select user_id from ${tx('public.'+table)} where user_id=${owner}`;if(sub===owner)expect(rows.length).toBeGreaterThan(0);else expect(rows).toHaveLength(0);await expect(tx.savepoint(s=>s`delete from ${s('public.'+table)} where user_id=${owner}`)).rejects.toMatchObject({code:"42501"});}
    });
  });
  it("pins Garmin associations and defaults a new selection to latest while serializing competing version editors",async()=>{
    const {createWorkoutVersion}=await import("../src/server/workout-versions");const db=getDb();
    const a=await createWorkoutTemplate(owner,{name:"Syntetisk kobling",exercises:[{name:"A",description:""}],requestId:request()});
    const [activity]=await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone) values(${owner},'2026-10-01T10:00:00Z','Syntetisk versjonsaktivitet','strength_training',600,'{"provider":"garmin"}','garmin',${request()},'Europe/Oslo') returning id`;
    const linked=await setActivityWorkout(owner,activity.id,{templateId:a.id,expectedRevision:0,requestId:request()});expect(linked).toMatchObject({versionId:a.versionId,versionNumber:1,versionOrigin:"selected"});
    const results=await Promise.allSettled(["B","C"].map(name=>createWorkoutVersion(owner,a.id,{name,exercises:a.exercises,expectedRevision:1,requestId:request()})));
    expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);expect(results.find(r=>r.status==="rejected")).toMatchObject({reason:{status:409}});
    expect(await getActivityWorkout(owner,activity.id)).toMatchObject({versionId:a.versionId,versionNumber:1});
    const newest=(await getWorkoutTemplate(owner,a.id)).template;
    expect(await setActivityWorkout(owner,activity.id,{templateId:a.id,expectedRevision:linked.revision,requestId:request()})).toMatchObject({versionId:newest.versionId,versionNumber:2,revision:linked.revision+1});
    await archiveWorkoutTemplate(owner,a.id,{archived:true,expectedRevision:newest.revision,requestId:request()});
    await expect(db`update public.activity_workout_links set version_id=${a.versionId} where user_id=${owner} and activity_id=${activity.id}`).rejects.toMatchObject({code:"23514"});
  });
});
