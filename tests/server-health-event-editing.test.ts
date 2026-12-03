import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
import { getDb } from '../src/server/db';
import { createHealthEventWithInsights,updateHealthEventWithInsights } from '../src/server/event-jobs';
import {planReviewRetirement} from '../src/server/health-review-retirement';
import { reconciliationDataHash } from '../src/lib/reconciliation-hash';

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.port!=='55332'||url.pathname!=='/postgres')throw new Error('Refusing non-LifeHint test database');}
let owner='',other='';
const input={type:'illness' as const,title:'Uavhengig syntetisk hendelse',startDate:'2026-01-01',endDate:'2026-01-03',notes:'Opprinnelig syntetisk tekst',symptoms:[{code:'synthetic_symptom',label:'Syntetisk symptom',severity:3,notes:'Syntetisk detalj'}],factors:[{code:'synthetic_factor',label:'Syntetisk faktor',value:true}],actions:[{id:'c8c1b8b9-c066-4c9c-9c04-075d72d9c373',title:'Oppgitt tiltak',details:'Syntetisk beskrivelse uten anbefaling'}]};
async function snapshot(userId:string,date:string){const [row]=await getDb()`insert into public.insight_snapshots(user_id,date,data,input_version) values(${userId},${date},'{}',${crypto.randomUUID()}) returning id`;return row.id as string;}
describe.skipIf(!testUrl)('health event mutation ownership, revisions and receipts',()=>{
  beforeAll(()=>{process.env.DATABASE_URL=testUrl;});
  beforeEach(async()=>{owner=crypto.randomUUID();other=crypto.randomUUID();for(const id of [owner,other]){await getDb()`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await getDb()`insert into public.profiles(user_id,is_demo) values(${id},true)`;}});
  afterEach(async()=>{const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${owner},${other})`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id in (${owner},${other})`;});
  afterAll(async()=>{await getDb().end();});
  it('creates exactly once across simultaneous retries and retains structured fields',async()=>{
    const requestId=crypto.randomUUID();
    const [first,replay]=await Promise.all([createHealthEventWithInsights(owner,{...input,requestId}),createHealthEventWithInsights(owner,{...input,requestId})]);
    expect(replay).toEqual(first);expect(first).toMatchObject({...input,revision:1});
    expect(await getDb()`select id from public.health_events where user_id=${owner}`).toHaveLength(1);
    await expect(createHealthEventWithInsights(owner,{...input,title:'Endret tekst',requestId})).rejects.toMatchObject({status:409,code:'REQUEST_CONFLICT'});
    // A different owner can use the same request identity, without receiving this event.
    expect((await createHealthEventWithInsights(other,{...input,requestId})).id).not.toBe(first.id);
  });
  it('rejects another owner and stale revision without changing source records',async()=>{
    const event=await createHealthEventWithInsights(owner,input);
    const update={...input,title:'Redigert syntetisk tittel',expectedRevision:1,requestId:crypto.randomUUID()};
    await expect(updateHealthEventWithInsights(other,event.id,update)).rejects.toMatchObject({status:404});
    const changed=await updateHealthEventWithInsights(owner,event.id,update);expect(changed.revision).toBe(2);
    await expect(updateHealthEventWithInsights(owner,event.id,{...update,requestId:crypto.randomUUID()})).rejects.toMatchObject({status:409,code:'REVISION_CONFLICT'});
    const revisions=await getDb()`select before_record,after_record from public.source_revisions where user_id=${owner} and record_table='health_events' and record_id=${event.id}`;
    expect(revisions).toHaveLength(1);expect(revisions[0].before_record.notes).toBe(input.notes);expect(revisions[0].after_record.revision).toBe(2);
  });
  it('replays a successful PATCH after lost response and avoids revisions for unchanged edits',async()=>{
    const event=await createHealthEventWithInsights(owner,input);
    const unchanged=await updateHealthEventWithInsights(owner,event.id,{...input,expectedRevision:1,requestId:crypto.randomUUID()});expect(unchanged.revision).toBe(1);
    const patch={...input,notes:'Ny syntetisk tekst',expectedRevision:1,requestId:crypto.randomUUID()};
    const saved=await updateHealthEventWithInsights(owner,event.id,patch);
    expect(await updateHealthEventWithInsights(owner,event.id,patch)).toEqual(saved);
    const revisions=await getDb()`select id from public.source_revisions where user_id=${owner} and record_table='health_events' and record_id=${event.id}`;expect(revisions).toHaveLength(1);
  });
  it('invalidates both previous and replacement intervals while preserving unrelated owners and dates',async()=>{
    const event=await createHealthEventWithInsights(owner,input);
    const old=await snapshot(owner,'2026-01-12'),next=await snapshot(owner,'2026-05-12'),outside=await snapshot(owner,'2026-08-01'),foreign=await snapshot(other,'2026-05-12');
    const changed=await updateHealthEventWithInsights(owner,event.id,{...input,startDate:'2026-05-01',endDate:'2026-05-03',expectedRevision:1,requestId:crypto.randomUUID()});expect(changed.revision).toBe(2);
    const affected=await getDb()`select superseded from public.insight_snapshots where id in (${old},${next})`;expect(affected.every(row=>row.superseded)).toBe(true);
    const unaffected=await getDb()`select superseded from public.insight_snapshots where id in (${outside},${foreign})`;expect(unaffected.every(row=>!row.superseded)).toBe(true);
  });
  it('preserves imported source identity and original notes in audit when edited',async()=>{
    const [row]=await getDb()`insert into public.health_events(user_id,type,title,start_date,notes,source) values(${owner},'other','Syntetisk import','2026-01-01','Syntetisk original','{"provider":"prototype","externalId":"synthetic-only"}') returning id`;
    const saved=await updateHealthEventWithInsights(owner,String(row.id),{...input,expectedRevision:1,requestId:crypto.randomUUID()});
    expect(saved.source).toMatchObject({provider:'prototype',externalId:'synthetic-only'});
    const [revision]=await getDb()`select before_record from public.source_revisions where user_id=${owner} and record_table='health_events' and record_id=${row.id}`;expect(revision.before_record.notes).toBe('Syntetisk original');
  });
  it('enforces definition/receipt same-owner references and owner-only read policies',async()=>{
    const [clinical]=await getDb()`insert into public.clinical_records(user_id,source_provider,external_id,kind,data) values(${owner},'manual','synthetic-definition','archive','{"name":"synthetic"}') returning id`;
    await getDb()`insert into public.symptom_definitions(user_id,code,label,source_clinical_record_id) values(${owner},'synthetic','Syntetisk begrep',${clinical.id})`;
    await expect(getDb()`insert into public.symptom_definitions(user_id,code,label,source_clinical_record_id) values(${other},'synthetic','Syntetisk begrep',${clinical.id})`).rejects.toMatchObject({code:'23503'});
    const event=await createHealthEventWithInsights(owner,input);
    await expect(getDb()`insert into private.health_event_requests(user_id,request_id,event_id,operation,input_hash,response) values(${other},${crypto.randomUUID()},${event.id},'create','synthetic','{}')`).rejects.toMatchObject({code:'23503'});
    for(const id of [owner,other]){
      const sessionId=crypto.randomUUID();await getDb()`insert into auth.sessions(id,user_id,created_at,updated_at) values(${sessionId},${id},now(),now())`;
      const visible=await getDb().begin(async tx=>{await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:id,session_id:sessionId,role:'authenticated',aal:'aal2'})},true)`;await tx`set local role authenticated`;return tx`select code from public.symptom_definitions where user_id=${owner}`;});
      expect(visible).toHaveLength(id===owner?1:0);
      await expect(getDb().begin(async tx=>{await tx`set local role authenticated`;return tx`select * from private.health_event_requests`;})).rejects.toMatchObject({code:'42501'});
    }
    await expect(getDb().begin(async tx=>{await tx`set local role anon`;return tx`select * from public.symptom_definitions`;})).rejects.toMatchObject({code:'42501'});
    await expect(getDb()`update public.health_events set user_id=${other} where user_id=${owner} and id=${event.id}`).rejects.toMatchObject({code:'42501'});
  });
  it('projects reviewed mappings only from privileged receipts and owned relations',async()=>{
    const [clinical]=await getDb()`insert into public.clinical_records(user_id,source_provider,external_id,kind,data) values(${owner},'manual','synthetic-projection','archive','{"name":"Syntetisk begrep","reviewedMapping":{"kind":"symptom-definition","definitionId":"forged"}}') returning id`;
    const profile={userId:owner,displayName:'Syntetisk',timeZone:'Europe/Oslo',isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(true);
    const [definition]=await getDb()`insert into public.symptom_definitions(user_id,code,label,source_clinical_record_id) values(${owner},'synthetic_projection','Syntetisk begrep',${clinical.id}) returning id`;
    const result={mappings:[{recordId:String(clinical.id),kind:'symptom-definition',definitionId:String(definition.id)}]};
    await getDb()`insert into private.request_receipts(user_id,request_id,operation,result) values(${other},${crypto.randomUUID()},'symptom_reconcile',${getDb().json(result)})`;
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(true);
    await getDb()`insert into private.request_receipts(user_id,request_id,operation,result) values(${owner},${crypto.randomUUID()},'symptom_reconcile',${getDb().json(result)})`;
    // A receipt from an older implementation has no frozen source proof.
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(true);
    const [frozen]=await getDb()`select * from public.clinical_records where user_id=${owner} and id=${clinical.id}`;
    const proof={sourceRevision:Number(frozen.revision),sourceDataHash:reconciliationDataHash(frozen.data),sourceProvider:String(frozen.source_provider),sourceExternalId:String(frozen.external_id),code:'synthetic_projection',label:'Syntetisk begrep'};
    const verified={mappings:[{...result.mappings[0],...proof}]};
    await getDb()`insert into private.request_receipts(user_id,request_id,operation,result) values(${owner},${crypto.randomUUID()},'symptom_reconcile',${getDb().json(verified)})`;
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(false);
    // A reviewed source can reuse an existing manual definition with no import FK.
    await getDb()`update public.symptom_definitions set source_clinical_record_id=null where user_id=${owner} and id=${definition.id}`;
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(false);
    await getDb()`update public.clinical_records set import_conflict='{"synthetic":"new source"}' where user_id=${owner} and id=${clinical.id}`;
    const [conflicted]=await getDb()`select * from public.clinical_records where user_id=${owner} and id=${clinical.id}`;
    await getDb()`insert into private.request_receipts(user_id,request_id,operation,result) values(${owner},${crypto.randomUUID()},'symptom_reconcile',${getDb().json({mappings:[{...verified.mappings[0],sourceRevision:Number(conflicted.revision)}]})})`;
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(true);
  });
  it('returns reviewed links to review when their current event no longer contains the symptom',async()=>{
    const [clinical]=await getDb()`insert into public.clinical_records(user_id,source_provider,external_id,kind,data) values(${owner},'prototype','synthetic-reviewed-link','archive','{"name":"Synthetic link"}') returning *`;
    const event=await createHealthEventWithInsights(owner,input);
    const mapping={recordId:String(clinical.id),kind:'event-symptom',eventId:event.id,code:input.symptoms[0].code,label:input.symptoms[0].label,sourceRevision:Number(clinical.revision),sourceDataHash:reconciliationDataHash(clinical.data),sourceProvider:String(clinical.source_provider),sourceExternalId:String(clinical.external_id)};
    await getDb()`insert into private.request_receipts(user_id,request_id,operation,result) values(${owner},${crypto.randomUUID()},'symptom_reconcile',${getDb().json({mappings:[mapping]})})`;
    const profile={userId:owner,displayName:'Syntetisk',timeZone:'Europe/Oslo',isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(false);
    await updateHealthEventWithInsights(owner,event.id,{...input,symptoms:[],expectedRevision:1,requestId:crypto.randomUUID()});
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(true);
  });
  it('requires the exact frozen source data even if a receipt has the newest revision',async()=>{
    const [clinical]=await getDb()`insert into public.clinical_records(user_id,source_provider,external_id,kind,data) values(${owner},'prototype','synthetic-source-proof','archive','{"name":"Synthetic original"}') returning *`;
    const [definition]=await getDb()`insert into public.symptom_definitions(user_id,code,label) values(${owner},'synthetic_source_proof','Syntetisk begrep') returning id`;
    const originalHash=reconciliationDataHash(clinical.data);
    const [changed]=await getDb()`update public.clinical_records set data='{"name":"Synthetic changed"}' where user_id=${owner} and id=${clinical.id} returning revision`;
    const mapping={recordId:String(clinical.id),kind:'symptom-definition',definitionId:String(definition.id),code:'synthetic_source_proof',label:'Syntetisk begrep',sourceRevision:Number(changed.revision),sourceDataHash:originalHash,sourceProvider:String(clinical.source_provider),sourceExternalId:String(clinical.external_id)};
    await getDb()`insert into private.request_receipts(user_id,request_id,operation,result) values(${owner},${crypto.randomUUID()},'symptom_reconcile',${getDb().json({mappings:[mapping]})})`;
    const profile={userId:owner,displayName:'Syntetisk',timeZone:'Europe/Oslo',isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};
    expect((await planReviewRetirement(profile.userId)).records.some(row=>row.id===clinical.id)).toBe(true);
  });
});
