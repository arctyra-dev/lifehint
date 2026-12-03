import 'server-only';
import {createHash} from 'node:crypto';
import {getDb,type Transaction} from './db';
import {getReviewedWorkoutMappings} from './workout-reconciliation';
import {reconciliationDataHash} from '../lib/reconciliation-hash';
import type {LegacyClinicalSource} from '../domain/legacy-workouts';
import {redactRetiredPrototypeEnvelope} from '../domain/retired-clinical-sources';

interface Candidate {id:string;fingerprint:string;sourceProvider:string;externalId:string}
export interface ReviewRetirementPlan {userId:string;records:Candidate[]}
function fingerprint(row:Record<string,unknown>){return createHash('sha256').update(JSON.stringify(row)).digest('hex');}

/** Redaction deliberately follows the normal source trigger, then redacts both
 * sides of every envelope revision, including the revision created by this edit. */
export async function redactRetiredPrototypeEnvelopesTx(tx:Transaction,userId:string,exclusiveIds:ReadonlySet<string>){
 if(!exclusiveIds.size)return;
 const rows=await tx`select id,data from public.raw_records where user_id=${userId} and source_provider='prototype' and data->>'kind'='prototype_export_envelope' for update`;
 for(const row of rows){const data=redactRetiredPrototypeEnvelope(row.data,exclusiveIds);if(data!==row.data)await tx`update public.raw_records set data=${tx.json(data as never)} where user_id=${userId} and id=${row.id}`;}
 const history=await tx`select id,before_record,after_record from public.source_revisions where user_id=${userId} and record_table='raw_records' and (before_record#>>'{data,kind}'='prototype_export_envelope' or after_record#>>'{data,kind}'='prototype_export_envelope') for update`;
 for(const row of history){
  const redact=(snapshot:Record<string,unknown>)=>{if(snapshot.source_provider!=='prototype')return snapshot;const data=redactRetiredPrototypeEnvelope(snapshot.data,exclusiveIds);return data===snapshot.data?snapshot:{...snapshot,data};};
  const before=redact(row.before_record),after=redact(row.after_record);
  if(before!==row.before_record||after!==row.after_record)await tx`update public.source_revisions set before_record=${tx.json(before as never)},after_record=${tx.json(after as never)} where user_id=${userId} and id=${row.id}`;
 }
}

/** Maintenance-only inventory of the former review panel, with its original trusted mapping rules. */
export async function planReviewRetirement(userId:string):Promise<ReviewRetirementPlan>{
 const db=getDb(),rows=await db`select * from public.clinical_records where user_id=${userId} order by id`;
 const mapped=new Set((await getReviewedWorkoutMappings(userId,rows as unknown as LegacyClinicalSource[])).keys());
 const proofs=await db`select c.*,m.mapping,d.code as definition_code,d.label as definition_label,e.symptoms as event_symptoms from private.request_receipts r
 cross join lateral jsonb_array_elements(case when jsonb_typeof(r.result->'mappings')='array' then r.result->'mappings' else '[]'::jsonb end) m(mapping)
 join public.clinical_records c on c.user_id=r.user_id and c.id::text=m.mapping->>'recordId'
 left join public.symptom_definitions d on d.user_id=r.user_id and d.id::text=m.mapping->>'definitionId'
 left join public.health_events e on e.user_id=r.user_id and e.id::text=m.mapping->>'eventId'
 where r.user_id=${userId} and r.operation='symptom_reconcile'`;
 for(const row of proofs){
  const proof=row.mapping;
  if(row.import_conflict||proof.sourceRevision!==Number(row.revision)||proof.sourceProvider!==row.source_provider||proof.sourceExternalId!==row.external_id||proof.sourceDataHash!==reconciliationDataHash(row.data))continue;
  if(proof.kind==='symptom-definition'&&proof.code===row.definition_code&&proof.label===row.definition_label)mapped.add(String(row.id));
  if(proof.kind==='event-symptom'&&Array.isArray(row.event_symptoms)&&row.event_symptoms.some((value:{code?:string})=>value.code===proof.code))mapped.add(String(row.id));
 }
 const displayedKinds=new Set(['condition','regimen','lab','goal','preference','archive']);
 return {userId,records:rows.filter(row=>displayedKinds.has(row.kind)&&!mapped.has(String(row.id))&&(row.needs_review||row.kind==='archive'||row.kind==='regimen'&&!['medication','supplement'].includes(row.subtype)||row.kind==='preference'&&!['food','training'].includes(row.subtype))).map(row=>({id:String(row.id),fingerprint:fingerprint(row),sourceProvider:String(row.source_provider),externalId:String(row.external_id)}))};
}

/** Caller supplies the reviewed exact plan; never guesses, broadens scope or deletes normalized targets. */
export async function retireHealthReviewTx(tx:Transaction,plan:ReviewRetirementPlan){
 const [owner]=await tx`select user_id from public.profiles where user_id=${plan.userId} for update`;if(!owner)throw Error('Retirement owner missing');
 const ids=plan.records.map(record=>record.id);if(!ids.length)return {records:0,history:0,raw:0};
 if(new Set(ids).size!==ids.length)throw Error('Duplicate retirement IDs');
 const rows=await tx`select * from public.clinical_records where user_id=${plan.userId} and id=any(${ids}::uuid[]) order by id for update`;
 if(rows.length!==ids.length||plan.records.some(record=>{const row=rows.find(row=>row.id===record.id);return !row||record.fingerprint!==fingerprint(row)||record.sourceProvider!==row.source_provider||record.externalId!==row.external_id;}))throw Error('Review data changed; create a fresh plan');
 // A legacy-source pointer is not the normalized symptom itself. Clear only
 // that optional pointer; retain the definition, code, label and creation time.
 await tx`update public.symptom_definitions set source_clinical_record_id=null where user_id=${plan.userId} and source_clinical_record_id=any(${ids}::uuid[])`;
 const sources=await tx`select r.id,r.source_provider,r.external_id,exists(select 1 from public.provenance p where p.user_id=r.user_id and p.raw_record_id=r.id and (p.target_table<>'clinical_records' or not(p.target_id=any(${ids}::uuid[])))) as shared from public.raw_records r where r.user_id=${plan.userId} and exists(select 1 from public.clinical_records c where c.user_id=r.user_id and c.source_provider=r.source_provider and c.external_id=r.external_id and c.id=any(${ids}::uuid[])) for update`;
 const raw=sources.filter(row=>!row.shared);
 const shared=new Set(sources.filter(row=>row.shared).map(row=>`${row.source_provider}:${row.external_id}`));
 const exclusivePrototype=new Set(rows.filter(row=>row.source_provider==='prototype'&&!shared.has(`prototype:${row.external_id}`)).map(row=>String(row.external_id)));
 for(const row of rows)await tx`insert into private.clinical_source_retirements(user_id,source_provider,external_id) values(${plan.userId},${row.source_provider},${row.external_id}) on conflict do nothing`;
 const history=await tx`delete from public.source_revisions where user_id=${plan.userId} and record_table='clinical_records' and record_id=any(${ids}::uuid[]) returning id`;
 await tx`delete from public.provenance where user_id=${plan.userId} and target_table='clinical_records' and target_id=any(${ids}::uuid[])`;
 await tx`delete from public.clinical_records where user_id=${plan.userId} and id=any(${ids}::uuid[])`;
 if(raw.length){
  await tx`delete from public.source_revisions where user_id=${plan.userId} and record_table='raw_records' and record_id=any(${raw.map(row=>row.id)}::uuid[])`;
  await tx`delete from public.raw_records where user_id=${plan.userId} and id=any(${raw.map(row=>row.id)}::uuid[])`;
 }
 await redactRetiredPrototypeEnvelopesTx(tx,plan.userId,exclusivePrototype);
 return {records:rows.length,history:history.length,raw:raw.length};
}
