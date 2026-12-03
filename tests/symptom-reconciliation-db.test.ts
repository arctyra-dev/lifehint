import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
import { getDb } from '../src/server/db';
import { applyReviewedSymptomReconciliation,eventReconciliationContentHash,reconciliationDataHash,type ReviewedSymptomPlan } from '../src/server/symptom-reconciliation';

// Independent synthetic source rows; no owner records are used by these tests.
const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.port!=='55332'||url.pathname!=='/postgres')throw Error('Refusing non-LifeHint test database');}
let owner='',other='';
async function fixture(withLinks=true):Promise<ReviewedSymptomPlan>{
  const db=getDb();
  const source={provider:'prototype',externalId:'synthetic:symptom:21'};
  const [definition]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'archive',${db.json({name:'Synthetic concept',notes:'',date:null,source,details:{collection:'symptom',original:{id:21,name:'Synthetic concept'}}})},'prototype',${source.externalId}) returning *`;
  const freeze=(row:typeof definition)=>({recordId:String(row.id),expectedRevision:Number(row.revision),sourceProvider:String(row.source_provider),sourceExternalId:String(row.external_id),sourceDataHash:reconciliationDataHash(row.data)});
  const plan:ReviewedSymptomPlan={version:1,planId:crypto.randomUUID(),ownerId:owner,reviewed:true,definitions:[{...freeze(definition),code:'synthetic_concept',label:'Syntetisk begrep'}],links:[]};
  if(!withLinks)return plan;
  const eventSource={provider:'prototype',externalId:'synthetic:illness_episode:41'};
  const [event]=await db`insert into public.health_events(user_id,type,title,start_date,end_date,notes,symptoms,actions,source) values(${owner},'illness','Syntetisk historisk hendelse','2026-01-12','2026-01-14','Behold dette notatet','[]',${db.json([{id:crypto.randomUUID(),title:'Syntetisk tiltak',details:'Uendret doseopplysning'}])},${db.json(eventSource)}) returning *`;
  plan.event={id:String(event.id),expectedRevision:1,sourceProvider:'prototype',sourceExternalId:eventSource.externalId,contentHash:eventReconciliationContentHash(event)};
  const [link]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'archive',${db.json({name:'synthetic link',notes:'',date:'2026-01-13',details:{collection:'illness_symptom',original:{illness_id:41,symptom_id:21,start_date:'2026-01-13',end_date:null,severity:9}}})},'prototype','synthetic:illness_symptom:41:21') returning *`;
  plan.links=[{...freeze(link),code:'synthetic_concept',legacyIllnessId:41,legacySymptomId:21}];
  return plan;
}

describe.skipIf(!testUrl)('reviewed symptom reconciliation in isolated database',()=>{
  beforeAll(()=>{process.env.DATABASE_URL=testUrl;});
  beforeEach(async()=>{owner=crypto.randomUUID();other=crypto.randomUUID();const db=getDb();for(const id of [owner,other]){await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;}});
  afterEach(async()=>{const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${owner},${other})`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id in (${owner},${other})`;});
  afterAll(async()=>{await getDb().end();});

  it('catalogues an undated definition without creating a dated occurrence or changing its original',async()=>{
    const plan=await fixture(false);const db=getDb();const [before]=await db`select * from public.clinical_records where id=${plan.definitions[0].recordId}`;
    const result=await applyReviewedSymptomReconciliation(owner,plan);
    expect(result.definitions).toHaveLength(1);expect(result.links).toHaveLength(0);
    expect(await db`select id from public.daily_entries where user_id=${owner}`).toHaveLength(0);
    expect(await db`select id from public.health_events where user_id=${owner}`).toHaveLength(0);
    const [after]=await db`select * from public.clinical_records where id=${before.id}`;expect(after).toEqual(before);
    expect(await db`select code,label,source_clinical_record_id from public.symptom_definitions where user_id=${owner}`).toMatchObject([{code:'synthetic_concept',label:'Syntetisk begrep',source_clinical_record_id:before.id}]);
  });
  it('attaches only explicit links once, preserves unknown-scale details, notes and actions, and audits the event',async()=>{
    const plan=await fixture();const db=getDb();const [before]=await db`select * from public.health_events where id=${plan.event!.id}`;
    const result=await applyReviewedSymptomReconciliation(owner,plan);
    expect(result.event).toMatchObject({revision:2,notes:before.notes,actions:before.actions,symptoms:[{code:'synthetic_concept',label:'Syntetisk begrep',severity:null}]});
    expect(result.event!.symptoms![0].notes).toContain('2026-01-13');expect(result.event!.symptoms![0].notes).toContain('9');expect(result.event!.symptoms![0].notes).toContain('uavklart');
    expect(await db`select id from public.source_revisions where user_id=${owner} and record_table='health_events'`).toHaveLength(1);
    const replay=await applyReviewedSymptomReconciliation(owner,plan);expect(replay.replayed).toBe(true);
    expect(await db`select id from public.symptom_definitions where user_id=${owner}`).toHaveLength(1);
    const [after]=await db`select * from public.health_events where id=${before.id}`;expect(after.revision).toBe(2);expect(after.source).toEqual(before.source);
    expect(await db`select id from public.daily_entries where user_id=${owner}`).toHaveLength(0);
  });
  it('rejects a changed clinical source before any partial catalogue or event write',async()=>{
    const plan=await fixture();const db=getDb();await db`update public.clinical_records set data=jsonb_set(data,'{notes}','"Changed independently"') where id=${plan.links[0].recordId}`;
    await expect(applyReviewedSymptomReconciliation(owner,plan)).rejects.toMatchObject({status:409});
    expect(await db`select id from public.symptom_definitions where user_id=${owner}`).toHaveLength(0);
    const [event]=await db`select revision,symptoms from public.health_events where id=${plan.event!.id}`;expect(event).toEqual({revision:1,symptoms:[]});
  });
  it('rejects a changed event and leaves catalogue and request receipts untouched',async()=>{
    const plan=await fixture();const db=getDb();await db`update public.health_events set notes='Another editor' where id=${plan.event!.id}`;
    await expect(applyReviewedSymptomReconciliation(owner,plan)).rejects.toMatchObject({status:409});
    expect(await db`select id from public.symptom_definitions where user_id=${owner}`).toHaveLength(0);
    expect(await db`select request_id from private.request_receipts where user_id=${owner}`).toHaveLength(0);
  });
  it('checks frozen content even when a caller supplies the latest source or event revision',async()=>{
    const plan=await fixture();const db=getDb();
    await db`update public.clinical_records set data=jsonb_set(data,'{notes}','"Changed source"') where id=${plan.definitions[0].recordId}`;
    const movedRevision={...plan,definitions:plan.definitions.map(row=>({...row,expectedRevision:2}))};
    await expect(applyReviewedSymptomReconciliation(owner,movedRevision)).rejects.toMatchObject({status:409});
    expect(await db`select id from public.symptom_definitions where user_id=${owner}`).toHaveLength(0);
  });
  it('rejects another owner, missing review and a forged source identity',async()=>{
    const plan=await fixture();await expect(applyReviewedSymptomReconciliation(other,plan)).rejects.toMatchObject({status:403});
    await expect(applyReviewedSymptomReconciliation(owner,{...plan,reviewed:false})).rejects.toMatchObject({status:400});
    await expect(applyReviewedSymptomReconciliation(owner,{...plan,definitions:plan.definitions.map(row=>({...row,sourceExternalId:'forged'}))})).rejects.toMatchObject({status:409});
  });
  it('reuses a matching owned label without duplicates and keeps its stable existing code',async()=>{
    const plan=await fixture();const db=getDb();await db`insert into public.symptom_definitions(user_id,code,label) values(${owner},'existing_stable_code','Syntetisk begrep')`;
    const result=await applyReviewedSymptomReconciliation(owner,plan);
    expect(await db`select id from public.symptom_definitions where user_id=${owner}`).toHaveLength(1);expect(result.event!.symptoms![0].code).toBe('existing_stable_code');
    await expect(applyReviewedSymptomReconciliation(owner,{...plan,definitions:plan.definitions.map(row=>({...row,label:'A changed approved mapping'}))})).rejects.toMatchObject({status:409});
  });
  it('rolls catalogue inserts back when an existing symptom requires user reconciliation',async()=>{
    const plan=await fixture();const db=getDb();
    await db`update public.health_events set symptoms=${db.json([{code:'synthetic_concept',label:'Syntetisk begrep',severity:2,notes:'Existing independent observation'}])} where id=${plan.event!.id}`;
    const [event]=await db`select * from public.health_events where id=${plan.event!.id}`;
    plan.event={...plan.event!,expectedRevision:2,contentHash:eventReconciliationContentHash(event)};
    await expect(applyReviewedSymptomReconciliation(owner,plan)).rejects.toMatchObject({status:409});
    expect(await db`select id from public.symptom_definitions where user_id=${owner}`).toHaveLength(0);
    expect(await db`select request_id from private.request_receipts where user_id=${owner}`).toHaveLength(0);
    const [unchanged]=await db`select symptoms,revision from public.health_events where id=${plan.event!.id}`;expect(unchanged.revision).toBe(2);expect(unchanged.symptoms[0].severity).toBe(2);
  });
  it('scopes every frozen source and event reference to the supplied owner',async()=>{
    const plan=await fixture();await expect(applyReviewedSymptomReconciliation(other,{...plan,ownerId:other})).rejects.toMatchObject({status:409});
    const db=getDb();expect(await db`select id from public.symptom_definitions where user_id=${other}`).toHaveLength(0);
  });
  it('backfills proof on an old receipt only against the unchanged frozen source and target, without another event update',async()=>{
    const plan=await fixture();const db=getDb();await applyReviewedSymptomReconciliation(owner,plan);
    const [receipt]=await db`select result from private.request_receipts where user_id=${owner} and request_id=${plan.planId}`;
    receipt.result.mappings=receipt.result.mappings.map((mapping:Record<string,unknown>)=>({recordId:mapping.recordId,kind:mapping.kind,...(mapping.kind==='symptom-definition'?{definitionId:mapping.definitionId}:{eventId:mapping.eventId})}));
    await db`update private.request_receipts set result=${db.json(receipt.result)} where user_id=${owner} and request_id=${plan.planId}`;
    const [before]=await db`select * from public.health_events where id=${plan.event!.id}`;
    const replay=await applyReviewedSymptomReconciliation(owner,plan);
    expect(replay.replayed).toBe(true);
    expect(replay.mappings[0]).toMatchObject({sourceRevision:1,sourceDataHash:plan.definitions[0].sourceDataHash,sourceProvider:'prototype',sourceExternalId:plan.definitions[0].sourceExternalId,code:'synthetic_concept'});
    expect(replay.mappings[1]).toMatchObject({sourceRevision:1,sourceDataHash:plan.links[0].sourceDataHash,code:'synthetic_concept'});
    const [after]=await db`select * from public.health_events where id=${plan.event!.id}`;expect(after).toEqual(before);
    expect(await db`select id from public.source_revisions where user_id=${owner} and record_table='health_events'`).toHaveLength(1);
  });
  it('refuses proof backfill when an already mapped source changed, preserving the old receipt',async()=>{
    const plan=await fixture();const db=getDb();await applyReviewedSymptomReconciliation(owner,plan);
    const [receipt]=await db`select result from private.request_receipts where user_id=${owner} and request_id=${plan.planId}`;
    receipt.result.mappings=receipt.result.mappings.map((mapping:Record<string,unknown>)=>({recordId:mapping.recordId,kind:mapping.kind,...(mapping.kind==='symptom-definition'?{definitionId:mapping.definitionId}:{eventId:mapping.eventId})}));
    await db`update private.request_receipts set result=${db.json(receipt.result)} where user_id=${owner} and request_id=${plan.planId}`;
    await db`update public.clinical_records set data=jsonb_set(data,'{notes}','"A new unreviewed fact"') where id=${plan.links[0].recordId}`;
    await expect(applyReviewedSymptomReconciliation(owner,plan)).rejects.toMatchObject({status:409});
    const [unchanged]=await db`select result from private.request_receipts where user_id=${owner} and request_id=${plan.planId}`;expect(unchanged.result).toEqual(receipt.result);
    const [event]=await db`select revision from public.health_events where id=${plan.event!.id}`;expect(event.revision).toBe(2);
  });
  it('refuses a proof upgrade after reviewed target content changes',async()=>{
    const plan=await fixture();const db=getDb();await applyReviewedSymptomReconciliation(owner,plan);
    const [receipt]=await db`select result from private.request_receipts where user_id=${owner} and request_id=${plan.planId}`;
    await db`update public.health_events set notes='A newer edit' where id=${plan.event!.id}`;
    await expect(applyReviewedSymptomReconciliation(owner,plan)).rejects.toMatchObject({status:409});
    const [unchanged]=await db`select result from private.request_receipts where user_id=${owner} and request_id=${plan.planId}`;expect(unchanged.result).toEqual(receipt.result);
  });
});
