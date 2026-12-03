import { afterAll,afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
import { getDb } from '../src/server/db';
import { assertPrivateImportDatabase } from '../scripts/import-private';
import { makeLegacyWorkoutPlan,type TrainingReconciliationPlan } from '../src/domain/legacy-workouts';
import { applyReviewedTrainingReconciliation,getReviewedWorkoutMappings } from '../src/server/workout-reconciliation';
import {planReviewRetirement} from '../src/server/health-review-retirement';
import { getProfile } from '../src/server/repository';
const target=process.env.LIFEHINT_TEST_DATABASE_URL;if(target)assertPrivateImportDatabase(target,'test');
let owner='',other='';
beforeEach(async()=>{if(!target)return;process.env.DATABASE_URL=target;owner=crypto.randomUUID();other=crypto.randomUUID();const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${other},'authenticated','authenticated',${other+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${owner},true),(${other},true)`;});
afterEach(async()=>{if(target)await getDb()`delete from auth.users where id in (${owner},${other})`;});afterAll(async()=>{if(target)await getDb().end();});
async function fixture(){
  const remote=[{id:902,week:8,session:6,session_order:3,session_focus:'Syntetisk fokus',body_part:'Syntetisk område',exercise_name:'Syntetisk øvelse én',set_count:0,rep_min:null,rep_max:7,duration_low_min:'ukjent kildeverdi',duration_high_min:null,length_meter:null,warm_up:false,drop:false,note:'Uavhengig syntetisk instruksjon'},{id:908,week:8,session:6,session_order:9,session_focus:'Annet syntetisk fokus',body_part:null,exercise_name:'Syntetisk øvelse to',set_count:2,rep_min:5,rep_max:null,duration_low_min:null,duration_high_min:null,length_meter:'usikker tekst',warm_up:null,drop:null,note:null}];
  const db=getDb();for(const original of remote){const externalId=`synthetic:4_week_program:${original.id}`;await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'archive',${db.json({name:original.exercise_name,notes:original.note??'',date:null,source:{provider:'prototype',externalId},details:{collection:'4_week_program',original}})},'prototype',${externalId})`;}
  const sources=await db`select * from public.clinical_records where user_id=${owner} order by id`;
  const {plan}=makeLegacyWorkoutPlan(owner,sources as never,remote);plan.reviewed=true;return {plan,remote,sources};
}
const profile=()=>({userId:owner,displayName:'Syntetisk',timeZone:'Europe/Oslo',isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false});
describe.skipIf(!target)('reviewed workout reconciliation in isolated LifeHint DB',()=>{
  it('maps ordered exercises atomically, preserves every source byte and creates no execution; replay/concurrency never duplicates',async()=>{
    const {plan,remote,sources}=await fixture();const results=await Promise.all([applyReviewedTrainingReconciliation(owner,plan,remote),applyReviewedTrainingReconciliation(owner,plan,remote)]);
    expect(results.map(r=>r.replayed).sort()).toEqual([false,true]);expect(results[0].mappings).toHaveLength(2);
    const db=getDb();expect(await db`select * from public.clinical_records where user_id=${owner} order by id`).toEqual(sources);
    expect(await db`select id from public.workout_templates where user_id=${owner}`).toHaveLength(1);expect(await db`select id from public.activity_workout_links where user_id=${owner}`).toHaveLength(0);
    const shown=await getProfile(profile());expect(shown.archive.filter(row=>!row.reviewedMapping)).toHaveLength(0);
    const changedPlan={...plan,planId:crypto.randomUUID(),templates:plan.templates.map(t=>({...t,templateId:crypto.randomUUID()}))};
    await expect(applyReviewedTrainingReconciliation(owner,changedPlan,remote)).rejects.toMatchObject({status:409});
    expect(await db`select id from public.workout_templates where user_id=${owner}`).toHaveLength(1);
  });
  it('rejects owner/review/source changes and remote drift without partial creation',async()=>{
    const {plan,remote}=await fixture();
    await expect(applyReviewedTrainingReconciliation(other,plan,remote)).rejects.toMatchObject({status:403});
    await expect(applyReviewedTrainingReconciliation(owner,{...plan,reviewed:false},remote)).rejects.toMatchObject({status:400});
    await expect(applyReviewedTrainingReconciliation(owner,plan,[{...remote[0],note:'Changed remotely'},remote[1]])).rejects.toMatchObject({status:409});
    await getDb()`update public.clinical_records set data=jsonb_set(data,'{notes}','"Changed independently"') where user_id=${owner} and id=${plan.sourceRecords[0].recordId}`;
    await expect(applyReviewedTrainingReconciliation(owner,plan,remote)).rejects.toMatchObject({status:409});expect(await getDb()`select id from public.workout_templates where user_id=${owner}`).toHaveLength(0);
  });
  it('rejects forged content, reordered identities and changed collection membership',async()=>{
    const {plan,remote}=await fixture();
    const modified:TrainingReconciliationPlan={...plan,templates:plan.templates.map(t=>({...t,content:{...t.content,name:'Forged synthetic name'}}))};
    await expect(applyReviewedTrainingReconciliation(owner,modified,remote)).rejects.toMatchObject({status:409});
    await expect(applyReviewedTrainingReconciliation(owner,{...plan,templates:plan.templates.map(t=>({...t,sources:[...t.sources].reverse()}))},remote)).rejects.toMatchObject({status:409});
    await getDb()`delete from public.clinical_records where user_id=${owner} and id=${plan.sourceRecords[0].recordId}`;
    await expect(applyReviewedTrainingReconciliation(owner,plan,remote)).rejects.toMatchObject({status:409});
    expect(await getDb()`select id from public.workout_templates where user_id=${owner}`).toHaveLength(0);
  });
  for(const mode of ['revision','hash','identity','importConflict','missingTarget','badReceipt','foreignTarget','targetContent'] as const)it(`keeps sources under review when proof fails: ${mode}`,async()=>{
    const {plan,remote}=await fixture();await applyReviewedTrainingReconciliation(owner,plan,remote);const db=getDb();
    const [source]=await db`select * from public.clinical_records where user_id=${owner} order by id limit 1`;
    if(mode==='revision')await db`update private.request_receipts set result=jsonb_set(result,'{mappings,0,sourceRevision}','999') where user_id=${owner} and operation='workout_reconcile_v1'`;
    if(mode==='hash')await db`update public.clinical_records set data=jsonb_set(data,'{notes}','"Changed content"') where user_id=${owner} and id=${source.id}`;
    if(mode==='identity')await db`update private.request_receipts set result=jsonb_set(result,'{mappings,0,sourceExternalId}','"forged-source"') where user_id=${owner} and operation='workout_reconcile_v1'`;
    if(mode==='importConflict')await db`update public.clinical_records set import_conflict='{"kind":"archive","data":{}}' where user_id=${owner} and id=${source.id}`;
    if(mode==='missingTarget')await db`update private.request_receipts set result=jsonb_set(result,'{mappings,0,templateId}',${db.json(crypto.randomUUID())}) where user_id=${owner} and operation='workout_reconcile_v1'`;
    if(mode==='badReceipt')await db`update private.request_receipts set result='{"version":99,"mappings":[]}' where user_id=${owner} and operation='workout_reconcile_v1'`;
    if(mode==='foreignTarget'){const [foreign]=await db`insert into public.workout_templates(user_id,name,exercises) select ${other},name,exercises from public.workout_templates where user_id=${owner} returning id`;await db`update private.request_receipts set result=jsonb_set(result,'{mappings,0,templateId}',${db.json(foreign.id)}) where user_id=${owner} and operation='workout_reconcile_v1'`;}
    if(mode==='targetContent')await db`update private.request_receipts set result=jsonb_set(result,'{mappings,0,contentHash}',${db.json('0'.repeat(64))}) where user_id=${owner} and operation='workout_reconcile_v1'`;
    const sources=await db`select * from public.clinical_records where user_id=${owner}`;const mapping=await getReviewedWorkoutMappings(owner,sources as never);
    expect(mapping.size).toBeLessThan(2);expect((await planReviewRetirement(owner)).records.length).toBeGreaterThan(0);expect((await getProfile(profile())).archive).toEqual([]);
  });
});
