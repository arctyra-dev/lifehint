import {readFileSync} from 'node:fs';
import {afterAll,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {assertTestDatabase} from '../scripts/local';
import {getDb} from '../src/server/db';
const target=process.env.LIFEHINT_TEST_DATABASE_URL;
if(target){assertTestDatabase(target);process.env.DATABASE_URL=target;}
afterAll(async()=>{if(target)await getDb().end();});

describe.skipIf(!target)('version migration over existing synthetic training data',()=>{
 it('applies both complete migration files transactionally with nonempty templates and activity links',async()=>{
  const suffix=crypto.randomUUID().replaceAll('-',''),main=`lifehint_migration_${suffix}`,privateSchema=`lifehint_migration_private_${suffix}`;
  const rewrite=(source:string)=>source.replaceAll('public.',`${main}.`).replaceAll('private.',`${privateSchema}.`);
  const rollback=new Error('synthetic migration transaction rollback');
  try{await getDb().begin(async tx=>{
   await tx.unsafe(`create schema ${main}; create schema ${privateSchema};
     create table ${main}.profiles(user_id uuid primary key);
     create table ${main}.activities(id uuid primary key,user_id uuid not null,source_provider text,unique(user_id,id));
     create table ${main}.source_revisions(user_id uuid,record_table text,record_id uuid,before_record jsonb,after_record jsonb,before_known_at timestamptz,known_at timestamptz);
     create function ${privateSchema}.has_access(uuid) returns boolean language sql as 'select false';`);
   for(const migration of ['20261025094618_training_prototype.sql','20261025113454_workout_programs.sql','20261025122632_workout_formats.sql','20261025132231_workout_exercise_order.sql']){
    await tx.unsafe(rewrite(readFileSync(`supabase/migrations/${migration}`,'utf8')));
   }
   const owner=crypto.randomUUID(),program=crypto.randomUUID(),template=crypto.randomUUID(),activity=crypto.randomUUID();
   await tx.unsafe(`insert into ${main}.profiles values($1)`,[owner]);
   await tx.unsafe(`insert into ${main}.workout_programs(id,user_id,name) values($1,$2,'Syntetisk program')`,[program,owner]);
   await tx.unsafe(`insert into ${main}.workout_templates(id,user_id,name,exercises,exercise_order,program_id) values($1,$2,'Syntetisk bevart kilde','[{"name":"Syntetisk A"},{"name":"Syntetisk B"}]','{1,0}',$3)`,[template,owner,program]);
   await tx.unsafe(`insert into ${main}.activities values($1,$2,'garmin')`,[activity,owner]);
   await tx.unsafe(`insert into ${main}.activity_workout_links(user_id,activity_id,template_id) values($1,$2,$3)`,[owner,activity,template]);
   const [before]=await tx.unsafe(`select name,exercises,revision,known_at,exercise_order from ${main}.workout_templates where id=$1`,[template]);
   for(const migration of ['20261026102202_workout_content_versions.sql','20261026102220_workout_executions.sql']){
    await tx.unsafe(rewrite(readFileSync(`supabase/migrations/${migration}`,'utf8')));
   }
   const [after]=await tx.unsafe(`select name,exercises,revision,known_at,exercise_order from ${main}.workout_templates where id=$1`,[template]);
   expect(after).toEqual(before);
   const [link]=await tx.unsafe(`select revision,version_id,version_origin from ${main}.activity_workout_links where activity_id=$1`,[activity]);
   expect(link).toMatchObject({revision:1,version_origin:'migration_snapshot'});expect(link.version_id).toBeTruthy();
   const versions=await tx.unsafe(`select version,exercise_order from ${main}.workout_versions`);
   expect(versions).toMatchObject([{version:1,exercise_order:[1,0]}]);
   expect(await tx.unsafe(`select id from ${main}.workout_executions`)).toHaveLength(0);
   throw rollback;
  });}catch(error){if(error!==rollback)throw error;}
 });
});
