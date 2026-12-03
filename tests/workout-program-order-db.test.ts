import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
const session=vi.hoisted(()=>({userId:"",denied:false}));
vi.mock("../src/server/auth",()=>({requireSession:async()=>{if(session.denied)throw new HttpError(401,"UNAUTHENTICATED","Logg inn.");return {user:{id:session.userId},profile:{timeZone:"Europe/Oslo"}};}}));
import { assertTestDatabase } from "../scripts/local";
import { getDb } from "../src/server/db";
import { HttpError } from "../src/server/validation";
import * as workouts from "../src/server/workouts";
import { exportAccount } from "../src/server/account";
import { handleApi } from "../src/server/api";

const target=process.env.LIFEHINT_TEST_DATABASE_URL;
if(target)assertTestDatabase(target);
const request=()=>crypto.randomUUID(),users:string[]=[];
let owner:string,other:string;
const ids=(programs:{id:string}[])=>programs.map(program=>program.id);
async function createOwner(){const id=request();users.push(id);const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;return id;}
async function seedPrograms(){const a=await workouts.createWorkoutProgram(owner,{name:"Syntetisk A",requestId:request()}),b=await workouts.createWorkoutProgram(owner,{name:"Syntetisk B",requestId:request()}),c=await workouts.createWorkoutProgram(owner,{name:"Syntetisk C",requestId:request()});return [a,b,c];}
beforeAll(()=>{if(target)process.env.DATABASE_URL=target;});
beforeEach(async()=>{owner=await createOwner();other=await createOwner();session.userId=owner;session.denied=false;});
afterAll(async()=>{if(target){const db=getDb();for(const user of users)await db`delete from auth.users where id=${user}`;await db.end();}});

describe.skipIf(!target)("synthetic program layouts in isolated LifeHint database",()=>{
  it("persists and exports layout without rewriting any program, child or content version",async()=>{
    const [a,b,c]=await seedPrograms(),db=getDb();
    await workouts.createWorkoutTemplate(owner,{name:"Syntetisk barn",programId:a.id,exercises:[{name:"Syntetisk øvelse",description:""}],requestId:request()});
    const before=await exportAccount(owner),input={programIds:[c.id,a.id,b.id],expectedOrder:[a.id,b.id,c.id],requestId:request()};
    expect(ids(await workouts.setWorkoutProgramOrder(owner,input))).toEqual([c.id,a.id,b.id]);
    expect(ids(await workouts.listWorkoutPrograms(owner))).toEqual([c.id,a.id,b.id]);
    const after=await exportAccount(owner);
    for(const table of ["workout_programs","workout_templates","workout_versions","workout_program_versions","workout_program_version_members","source_revisions"])expect(after[table]).toEqual(before[table]);
    expect(after.workout_program_positions).toEqual(expect.arrayContaining([expect.objectContaining({user_id:owner,program_id:c.id,position:0}),expect.objectContaining({user_id:owner,program_id:a.id,position:1}),expect.objectContaining({user_id:owner,program_id:b.id,position:2})]));
    expect(await db`select * from public.workout_program_positions where user_id=${owner}`).toHaveLength(3);
    expect(await db`select request_id from private.request_receipts where user_id=${owner} and request_id=${input.requestId}`).toHaveLength(1);
  });
  it("replays the current list for uncertain retries and rejects reused keys with a changed body",async()=>{
    const [a,b,c]=await seedPrograms(),first={programIds:[c.id,a.id,b.id],expectedOrder:[a.id,b.id,c.id],requestId:request()};
    const saved=await workouts.setWorkoutProgramOrder(owner,first);
    const db=getDb(),positions=await db`select program_id,created_at,known_at from public.workout_program_positions where user_id=${owner} order by program_id`;
    expect(await workouts.setWorkoutProgramOrder(owner,first)).toEqual(saved);
    expect(await db`select program_id,created_at,known_at from public.workout_program_positions where user_id=${owner} order by program_id`).toEqual(positions);
    const latest=await workouts.setWorkoutProgramOrder(owner,{programIds:[b.id,c.id,a.id],expectedOrder:first.programIds,requestId:request()});
    const updated=await db`select program_id,created_at,known_at from public.workout_program_positions where user_id=${owner} order by program_id`;
    for(let index=0;index<positions.length;index++){expect(updated[index].created_at).toEqual(positions[index].created_at);expect(updated[index].known_at.getTime()).toBeGreaterThan(positions[index].known_at.getTime());}
    expect(await workouts.setWorkoutProgramOrder(owner,first)).toEqual(latest);
    await expect(workouts.setWorkoutProgramOrder(owner,{...first,programIds:[a.id,b.id,c.id]})).rejects.toMatchObject({status:409,code:"REQUEST_CONFLICT"});
    await expect(workouts.setWorkoutProgramOrder(owner,{...first,expectedOrder:first.programIds})).rejects.toMatchObject({status:409,code:"REQUEST_CONFLICT"});
  });
  it("rejects foreign, missing and stale permutations and serializes concurrent reorders",async()=>{
    const [a,b,c]=await seedPrograms(),expectedOrder=[a.id,b.id,c.id];
    const foreign=await workouts.createWorkoutProgram(other,{name:"Syntetisk fremmed",requestId:request()});
    for(const programIds of [[a.id,b.id],[a.id,b.id,foreign.id],[a.id,b.id,c.id,foreign.id]])await expect(workouts.setWorkoutProgramOrder(owner,{programIds,expectedOrder,requestId:request()})).rejects.toMatchObject({status:400,code:"INVALID_PROGRAM_ORDER"});
    expect(await workouts.listWorkoutPrograms(other)).toEqual([foreign]);
    const races=await Promise.allSettled([[c.id,a.id,b.id],[b.id,c.id,a.id]].map(programIds=>workouts.setWorkoutProgramOrder(owner,{programIds,expectedOrder,requestId:request()})));
    expect(races.filter(result=>result.status==="fulfilled")).toHaveLength(1);
    expect(races.find(result=>result.status==="rejected")).toMatchObject({reason:{status:409,code:"REVISION_CONFLICT"}});
    await expect(workouts.setWorkoutProgramOrder(owner,{programIds:expectedOrder,expectedOrder,requestId:request()})).rejects.toMatchObject({status:409});
  });
  it("appends newly created programs and preserves positions across rename and archive",async()=>{
    const [a,b,c]=await seedPrograms();
    const first={programIds:[c.id,a.id,b.id],expectedOrder:[a.id,b.id,c.id],requestId:request()};
    await workouts.setWorkoutProgramOrder(owner,first);
    await workouts.updateWorkoutProgram(owner,c.id,{name:"Syntetisk Z",archived:true,expectedRevision:c.revision,requestId:request()});
    expect(ids(await workouts.listWorkoutPrograms(owner))).toEqual([c.id,a.id,b.id]);
    const d=await workouts.createWorkoutProgram(owner,{name:"Syntetisk 0",requestId:request()});
    expect(ids(await workouts.listWorkoutPrograms(owner))).toEqual([c.id,a.id,b.id,d.id]);
    await expect(workouts.setWorkoutProgramOrder(owner,{programIds:[a.id,b.id,c.id],expectedOrder:first.programIds,requestId:request()})).rejects.toMatchObject({status:409});
    expect(ids(await workouts.setWorkoutProgramOrder(owner,first))).toEqual([c.id,a.id,b.id,d.id]);
    const empty=await createOwner();expect(await workouts.setWorkoutProgramOrder(empty,{programIds:[],expectedOrder:[],requestId:request()})).toEqual([]);
  });
  it("enforces live-session owner reads, no browser writes, same-owner references and cascade deletion",async()=>{
    const [a,b,c]=await seedPrograms(),db=getDb();
    await workouts.setWorkoutProgramOrder(owner,{programIds:[c.id,a.id,b.id],expectedOrder:[a.id,b.id,c.id],requestId:request()});
    const live=request();await db`insert into auth.sessions(id,user_id) values(${live},${owner})`;
    await db`insert into auth.mfa_factors(id,user_id,friendly_name,factor_type,status,secret,created_at,updated_at) values(${request()},${owner},'Syntetisk MFA','totp','verified','synthetic',now(),now())`;
    const browser=(sub:string,sessionId:string,aal="aal2",write?:"insert"|"update"|"delete")=>db.begin(async tx=>{
      await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub,role:"authenticated",aal,session_id:sessionId})},true)`;
      if(write==="insert")return tx`insert into public.workout_program_positions(user_id,program_id,position) values(${owner},${request()},0)`;
      if(write==="update")return tx`update public.workout_program_positions set position=9 where user_id=${owner}`;
      if(write==="delete")return tx`delete from public.workout_program_positions where user_id=${owner}`;
      return tx`select program_id from public.workout_program_positions where user_id=${owner}`;
    });
    expect(await browser(owner,live)).toHaveLength(3);expect(await browser(other,live)).toHaveLength(0);expect(await browser(owner,request())).toHaveLength(0);expect(await browser(owner,live,"aal1")).toHaveLength(0);
    for(const write of ["insert","update","delete"] as const)await expect(browser(owner,live,"aal2",write)).rejects.toMatchObject({code:"42501"});
    await expect(db.begin(async tx=>{await tx`set local role anon`;return tx`select * from public.workout_program_positions`;})).rejects.toMatchObject({code:"42501"});
    await expect(db`insert into public.workout_program_positions(user_id,program_id,position) values(${other},${a.id},0)`).rejects.toMatchObject({code:"23503"});
    await expect(db`update public.workout_program_positions set position=-1 where user_id=${owner}`).rejects.toMatchObject({code:"23514"});
    await expect(db`delete from public.workout_programs where user_id=${owner} and id=${b.id}`).rejects.toMatchObject({code:"42501"});
    expect((await exportAccount(other)).workout_program_positions).toEqual([]);
    await db`delete from public.profiles where user_id=${owner}`;
    expect(await db`select * from public.workout_program_positions where user_id=${owner}`).toHaveLength(0);
  });
  it("routes validated PATCH orders before the program-id route and uses private responses",async()=>{
    const [a,b,c]=await seedPrograms(),input={programIds:[c.id,a.id,b.id],expectedOrder:[a.id,b.id,c.id],requestId:request()};
    const patch=(payload:unknown,origin="https://localhost:3008")=>handleApi(new Request("https://localhost:3008/api/workout-programs/order",{method:"PATCH",headers:{"Content-Type":"application/json",Origin:origin},body:JSON.stringify(payload)}),["workout-programs","order"]);
    const response=await patch(input);expect(response.status).toBe(200);expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(ids((await response.json()).data.programs)).toEqual([c.id,a.id,b.id]);
    expect((await patch({...input,requestId:request()})).status).toBe(409);
    expect((await patch({...input,userId:other})).status).toBe(400);
    expect((await patch({...input,programIds:[a.id,a.id]})).status).toBe(400);
    expect((await patch(input,"https://foreign.synthetic.test")).status).toBe(403);
    session.denied=true;expect((await patch(input)).status).toBe(401);
  });
});
