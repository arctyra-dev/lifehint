import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
import { assertTestDatabase } from "../scripts/local";
import { prepareRepdbImport, importRepdbSnapshot } from "../scripts/import-exercises";
import { getDb } from "../src/server/db";
import { createExercise, getExercise, listExercises } from "../src/server/exercises";
import { createWorkoutTemplate, getWorkoutTemplate } from "../src/server/workouts";
import { exportAccount } from "../src/server/account";

const target=process.env.LIFEHINT_TEST_DATABASE_URL;
if(target) assertTestDatabase(target);
const owner=crypto.randomUUID(),other=crypto.randomUUID(),prefix=`Synthetic ${crypto.randomUUID()}`;
const temporaryOwners:string[]=[];
const sourceId=`synthetic-${crypto.randomUUID()}`;
const extraSourceIds:string[]=[];
function syntheticImport(name:string,id=`synthetic-${crypto.randomUUID()}`){
  extraSourceIds.push(id);
  return prepareRepdbImport({schema_version:3,exercises:[{id,name_en:name,description_en:"Independent synthetic import"}]});
}
const payload=(suffix:string)=>({name:`${prefix} ${suffix}`,description:"Synthetic description",aliases:[`Alias ${prefix}`],share:true as const,requestId:crypto.randomUUID()});
const snapshot=(name="Synthetic source initial")=>prepareRepdbImport({schema_version:3,note:"Independent synthetic test",exercises:[{id:sourceId,name_en:name,category:"synthetic category",equipment:"synthetic prop",primary_muscles:["synthetic primary"],secondary_muscles:["synthetic secondary"],instructions_en:["Synthetic step"],tips_en:["Synthetic tip"],met:3.5,tags:["synthetic vendor tag"],images:{flat:{main:"images/flat/synthetic-main.webp"}}}]});
beforeAll(async()=>{
  if(!target)return;
  process.env.DATABASE_URL=target;
  const db=getDb();
  await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${other},'authenticated','authenticated',${other+'@synthetic.test'})`;
  await db`insert into public.profiles(user_id,is_demo) values(${owner},true),(${other},true)`;
});
afterAll(async()=>{if(target){const db=getDb();await db`delete from auth.users where id in ${db([owner,other,...temporaryOwners])}`;await db`delete from public.exercises where (source='community' and normalized_name like ${prefix.toLocaleLowerCase("nb")+'%'}) or source_id in ${db([sourceId,...extraSourceIds])}`;await db.end();}});

describe.skipIf(!target)("shared exercises in isolated LifeHint database",()=>{
  it("publishes only generic fields with explicit consent, replays, and rejects request reuse",async()=>{
    const input=payload("consent"),created=await createExercise(owner,input);
    expect(created).toMatchObject({name:input.name,source:"community",sourceId:null,language:"nb",description:input.description,aliases:input.aliases,media:[],met:null});
    expect(created).not.toHaveProperty("userId"); expect(created).not.toHaveProperty("raw");
    expect(await getExercise(other,created.id)).toEqual(created);
    expect((await createExercise(owner,input)).id).toBe(created.id);
    await expect(createExercise(owner,{...input,name:input.name+" changed"})).rejects.toMatchObject({status:409});
    await expect(createExercise(owner,{...input,share:false} as unknown as typeof input)).rejects.toThrow();
    const exported=await exportAccount(owner);
    expect(exported.requestReceipts).toEqual(expect.arrayContaining([expect.objectContaining({request_id:input.requestId,operation:"exercise:create"})]));
    expect(exported).not.toHaveProperty("exercises");
  });
  it("serializes concurrent normalized duplicate names across accounts",async()=>{
    const first=payload("duplicate"),second={...payload("duplicate"),name:`  ${first.name.toUpperCase().replace(/ /g,"  ")} `};
    const results=await Promise.all([createExercise(owner,first),createExercise(other,second),createExercise(owner,first)]);
    expect(new Set(results.map(row=>row.id)).size).toBe(1);
    const db=getDb();const [count]=await db`select count(*) from public.exercises where id=${results[0].id}`;expect(Number(count.count)).toBe(1);
  });
  it("imports dry-run first, upserts stable IDs and privately preserves source metadata",async()=>{
    const db=getDb(),prepared=snapshot();
    expect(await importRepdbSnapshot(db,prepared)).toMatchObject({applied:false,count:1});
    expect(await db`select id from public.exercises where source_id=${sourceId}`).toHaveLength(0);
    await importRepdbSnapshot(db,prepared,{apply:true});
    const [row]=await db`select id from public.exercises where source_id=${sourceId}`;
    const before=await getExercise(owner,row.id);expect(before).toMatchObject({met:3.5,primaryMuscles:["synthetic primary"],secondaryMuscles:["synthetic secondary"],sourceId,media:[{url:"https://exercise-dataset.com/images/flat/synthetic-main.webp",position:"main"}]});
    const community=await createExercise(owner,payload("preserved"));
    await importRepdbSnapshot(db,snapshot("Synthetic source revised"),{apply:true});
    expect(await getExercise(owner,row.id)).toMatchObject({id:row.id,name:"Synthetic source revised"});
    expect(await getExercise(owner,community.id)).toEqual(community);
    const [source]=await db`select * from private.exercise_sources where exercise_id=${row.id}`;
    expect(source).toMatchObject({schema_version:3,raw_record:{id:sourceId},license:{licenseName:"RepDB Free License v1.0"},source_metadata:{note:"Independent synthetic test"}});
    expect(source.snapshot_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(await getExercise(other,row.id)).not.toHaveProperty("raw_record");
  });
  it("bounds pages, searches literal aliases, filters muscles and returns complete facets",async()=>{
    const input={...payload("search"),category:`${prefix} category`,equipment:`${prefix} equipment`,aliases:[`UniqueAlias ${prefix}`]};
    const created=await createExercise(owner,input);
    const page=await listExercises(other,{q:`UniqueAlias ${prefix}`,limit:1});
    expect(page).toMatchObject({total:1,nextOffset:null,exercises:[{id:created.id}]});
    expect(page.filters.categories).toContain(input.category);expect(page.filters.equipment).toContain(input.equipment);
    expect((await listExercises(owner,{q:"%"})).exercises).toHaveLength(0);
    expect((await listExercises(owner,{muscle:"synthetic secondary"})).exercises.some(row=>row.sourceId===sourceId)).toBe(true);
    expect((await listExercises(owner,{category:input.category,equipment:input.equipment})).total).toBe(1);
    expect((await listExercises(owner,{q:prefix,limit:1})).nextOffset).toBe(1);
    await expect(listExercises(owner,{limit:51})).rejects.toThrow();
    await expect(getExercise(owner,crypto.randomUUID())).rejects.toMatchObject({status:404});
  });
  it("reuses exact normalized vendor names for concurrent creators instead of publishing duplicates",async()=>{
    const db=getDb(),name=`${prefix} vendor canonical`;
    await importRepdbSnapshot(db,snapshot(name),{apply:true});
    const [vendor]=await db`select id from public.exercises where source='repdb' and source_id=${sourceId}`;
    const first={...payload("vendor canonical"),name},second={...payload("vendor canonical"),name:` ${name.toUpperCase().replace(/ /g,"  ")} `};
    const rows=await Promise.all([createExercise(owner,first),createExercise(other,second),createExercise(owner,first)]);
    expect(rows.every(row=>row.id===vendor.id && row.source==="repdb")).toBe(true);
    const [count]=await db`select count(*) from public.exercises where normalized_name=${name.toLocaleLowerCase("nb")}`;
    expect(Number(count.count)).toBe(1);
  });
  it("denies direct browser reads and writes for the catalogue and raw records",async()=>{
    const db=getDb();
    for(const role of ["anon","authenticated"]){
      await db.begin(async tx=>{
        await tx`set local role ${tx.unsafe(role)}`;
        for(const table of ["public.exercises","private.exercise_sources"]){
          await expect(tx.savepoint(s=>s`select * from ${s(table)}`)).rejects.toMatchObject({code:"42501"});
          await expect(tx.savepoint(s=>s`delete from ${s(table)}`)).rejects.toMatchObject({code:"42501"});
        }
      });
    }
    const tables=await db`select relname,relrowsecurity from pg_class where oid in ('public.exercises'::regclass,'private.exercise_sources'::regclass)`;
    expect(tables.every(row=>row.relrowsecurity)).toBe(true);
  });
  it("validates catalogue references and snapshots source names without changing legacy workouts",async()=>{
    const db=getDb(),[source]=await db`select id,name from public.exercises where source_id=${sourceId}`;
    const legacy=await createWorkoutTemplate(owner,{name:`${prefix} legacy`,exercises:[{name:"Independent legacy name",description:"Legacy prescription"}],requestId:crypto.randomUUID()});
    const selected=await createWorkoutTemplate(owner,{name:`${prefix} selected`,exercises:[{name:"Spoofed name",exerciseId:source.id,description:"My private prescription"}],requestId:crypto.randomUUID()});
    expect(selected.exercises).toEqual([{name:source.name,exerciseId:source.id,description:"My private prescription"}]);
    await importRepdbSnapshot(db,snapshot("Synthetic source final"),{apply:true});
    expect((await getWorkoutTemplate(owner,selected.id)).template.exercises).toEqual(selected.exercises);
    expect((await getWorkoutTemplate(owner,legacy.id)).template.exercises).toEqual(legacy.exercises);
    await expect(getWorkoutTemplate(other,selected.id)).rejects.toMatchObject({status:404});
    await expect(createWorkoutTemplate(owner,{name:"Synthetic invalid",exercises:[{name:"Invalid",description:"",exerciseId:crypto.randomUUID()}],requestId:crypto.randomUUID()})).rejects.toMatchObject({status:404});
  });
  it("keeps intentionally shared definitions after account deletion while deleting private receipts",async()=>{
    const temporary=crypto.randomUUID(),db=getDb();
    temporaryOwners.push(temporary);
    await db`insert into auth.users(id,aud,role,email) values(${temporary},'authenticated','authenticated',${temporary+'@synthetic.test'})`;
    await db`insert into public.profiles(user_id,is_demo) values(${temporary},true)`;
    const input=payload("survives deletion"),created=await createExercise(temporary,input);
    await db`delete from auth.users where id=${temporary}`;
    expect((await getExercise(owner,created.id)).id).toBe(created.id);
    expect(await db`select request_id from private.request_receipts where user_id=${temporary}`).toHaveLength(0);
  });
  it("quarantines incoming vendor names already published by the community without altering workouts",async()=>{
    const db=getDb(),input=payload("community before import"),community=await createExercise(owner,input);
    const workout=await createWorkoutTemplate(owner,{name:`${prefix} quarantine snapshot`,exercises:[{exerciseId:community.id,name:community.name,description:"Private prescription"}],requestId:crypto.randomUUID()});
    const prepared=syntheticImport(`  ${input.name.toUpperCase().replace(/ /g,"  ")}  `),id=prepared.records[0].exercise.sourceId;
    const result=await importRepdbSnapshot(db,prepared,{apply:true});
    expect(result).toMatchObject({applied:true,count:0,skippedCount:1,skippedSourceIds:[id]});
    expect(await db`select id from public.exercises where source_id=${id}`).toHaveLength(0);
    expect(await getExercise(owner,community.id)).toEqual(community);
    expect((await getWorkoutTemplate(owner,workout.id)).template.exercises).toEqual(workout.exercises);
  });
  it("skips renamed sources colliding with another catalogue row and preserves source identity and provenance on retry",async()=>{
    const db=getDb(),original=syntheticImport(`${prefix} stable incoming`);
    await importRepdbSnapshot(db,original,{apply:true});
    const id=original.records[0].exercise.sourceId;
    const [row]=await db`select id from public.exercises where source_id=${id}`;
    const before=await getExercise(owner,row.id),[provenance]=await db`select * from private.exercise_sources where exercise_id=${row.id}`;
    const blocker=await createExercise(other,payload("blocked rename")),renamed=syntheticImport(blocker.name,id!);
    expect(await importRepdbSnapshot(db,renamed,{apply:true})).toMatchObject({count:0,skippedCount:1,skippedSourceIds:[id]});
    expect(await getExercise(owner,row.id)).toEqual(before);
    expect(await db`select * from private.exercise_sources where exercise_id=${row.id}`).toEqual([provenance]);
    expect(await getExercise(owner,blocker.id)).toEqual(blocker);
    expect(await importRepdbSnapshot(db,original,{apply:true})).toMatchObject({count:1,skippedCount:0,skippedSourceIds:[]});
    expect(await getExercise(owner,row.id)).toEqual(before);
    const otherVendor=syntheticImport(before.name);
    expect(await importRepdbSnapshot(db,otherVendor,{apply:true})).toMatchObject({count:0,skippedCount:1,skippedSourceIds:[otherVendor.records[0].exercise.sourceId]});
  });
  it("serializes importer and creator on the same name lock before either can publish",async()=>{
    const db=getDb(),name=`${prefix} concurrent publication`,prepared=syntheticImport(name);
    const key=`exercise:community:${name.toLocaleLowerCase("nb")}`;
    let importing:ReturnType<typeof importRepdbSnapshot>|undefined,creating:ReturnType<typeof createExercise>|undefined;
    try{
      await db.begin(async tx=>{
        await tx`select pg_advisory_xact_lock(hashtextextended(${key},0))`;
        importing=importRepdbSnapshot(db,prepared,{apply:true});creating=createExercise(other,{...payload("concurrent publication"),name});
        let waiting=0;
        const deadline=Date.now()+1500;
        while(waiting<2&&Date.now()<deadline){
          const [locks]=await tx`select count(*) from pg_locks where locktype='advisory' and not granted and objid=((hashtextextended(${key},0) & 4294967295)::oid)`;
          waiting=Number(locks.count);
          if(waiting<2)await new Promise(resolve=>setTimeout(resolve,10));
        }
        expect(waiting).toBe(2);
        expect(await tx`select id from public.exercises where normalized_name=${name.toLocaleLowerCase("nb")}`).toHaveLength(0);
      });
    }finally{
      if(importing&&creating)await Promise.all([importing,creating]);
    }
    const rows=await db`select id from public.exercises where normalized_name=${name.toLocaleLowerCase("nb")}`;
    expect(rows).toHaveLength(1);
    expect((await creating!).id).toBe(rows[0].id);
  });
  it("imports reverse-order snapshots concurrently without deadlocks or duplicate vendor names",async()=>{
    const db=getDb(),a=syntheticImport(`${prefix} reverse a`),b=syntheticImport(`${prefix} reverse b`);
    const forward={...a,records:[...a.records,...b.records]},reverse={...a,records:[...b.records,...a.records]};
    const results=await Promise.all([importRepdbSnapshot(db,forward,{apply:true}),importRepdbSnapshot(db,reverse,{apply:true})]);
    expect(results.every(result=>result.count===2)).toBe(true);
    const ids=[a.records[0].exercise.sourceId!,b.records[0].exercise.sourceId!];
    expect(await db`select id from public.exercises where source_id in ${db(ids)}`).toHaveLength(2);
  });
});
