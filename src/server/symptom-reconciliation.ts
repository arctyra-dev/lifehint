import 'server-only';
import { z } from 'zod';
import type { HealthEvent } from '@/contracts';
import { reconciliationDataHash } from '@/lib/reconciliation-hash';
import { getDb } from './db';
import { updateHealthEventWithInsightsTx } from './event-jobs';
import { eventView } from './repository';
import { HttpError } from './validation';

const sourceFields={recordId:z.string().uuid(),expectedRevision:z.number().int().positive(),sourceProvider:z.string().min(1),sourceExternalId:z.string().min(1),sourceDataHash:z.string().regex(/^[a-f0-9]{64}$/)};
export const reviewedSymptomPlanSchema=z.object({
  version:z.literal(1),planId:z.string().uuid(),ownerId:z.string().uuid(),reviewed:z.literal(true),
  definitions:z.array(z.object({...sourceFields,code:z.string().trim().min(1).max(100),label:z.string().trim().min(1).max(120)}).strict()).min(1).max(80),
  links:z.array(z.object({...sourceFields,code:z.string().min(1).max(100),legacyIllnessId:z.number().int().positive(),legacySymptomId:z.number().int().positive()}).strict()).max(40),
  event:z.object({id:z.string().uuid(),expectedRevision:z.number().int().positive(),sourceProvider:z.string().min(1),sourceExternalId:z.string().min(1),contentHash:z.string().regex(/^[a-f0-9]{64}$/)}).strict().optional(),
}).strict().superRefine((plan,ctx)=>{
  const records=[...plan.definitions,...plan.links].map(row=>row.recordId);
  if(new Set(records).size!==records.length||new Set(plan.definitions.map(row=>row.code)).size!==plan.definitions.length||new Set(plan.links.map(row=>row.code)).size!==plan.links.length)ctx.addIssue({code:'custom',message:'Each source and concept must be reviewed once.'});
  if(plan.links.length&&!plan.event)ctx.addIssue({code:'custom',message:'Dated links require the reviewed existing event.'});
});
export type ReviewedSymptomPlan=z.infer<typeof reviewedSymptomPlanSchema>;
type Row=Record<string,unknown>;
export { reconciliationDataHash } from '@/lib/reconciliation-hash';
const date=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
/** The frozen view excludes migration/audit timestamps but includes every editable field. */
export function eventReconciliationContentHash(input:unknown){
  const row=input as Row;
  return reconciliationDataHash({type:row.type,title:row.title,startDate:date(row.startDate??row.start_date),endDate:row.endDate??row.end_date?date(row.endDate??row.end_date):null,notes:row.notes,symptoms:row.symptoms??[],factors:row.factors??[],actions:row.actions??[]});
}
const normalized=(value:string)=>value.trim().normalize('NFKC').toLocaleLowerCase('nb-NO');
const conflict=()=>new HttpError(409,'RECONCILIATION_CONFLICT','Kilden eller opplysningene er endret. Gjennomgå et nytt forslag før flytting.');
function original(row:Row){return ((row.data as {details?:{original?:Row}})?.details?.original)??{};}
function collection(row:Row){return (row.data as {details?:{collection?:string}})?.details?.collection;}
function validDate(value:unknown):value is string{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const parsed=new Date(`${value}T12:00:00Z`);return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
export interface SymptomReconciliationResult {
  inputHash:string;
  definitions:Array<{recordId:string;definitionId:string;code:string;label:string}>;
  links:Array<{recordId:string;eventId:string;code:string;label:string;startedOn:string;stoppedOn:string|null;originalSeverity:unknown;severityScale:'unconfirmed'}>;
  mappings:Array<MappingProof&({kind:'symptom-definition';definitionId:string}|{kind:'event-symptom';eventId:string})>;
  event?:HealthEvent;
  replayed:boolean;
}
interface MappingProof {recordId:string;sourceRevision:number;sourceDataHash:string;sourceProvider:string;sourceExternalId:string;code:string;label:string}
function provenMappings(plan:ReviewedSymptomPlan,definitions:SymptomReconciliationResult['definitions'],links:SymptomReconciliationResult['links']):SymptomReconciliationResult['mappings']{
  const proof=(recordId:string,code:string,label:string)=>{
    const expected=[...plan.definitions,...plan.links].find(item=>item.recordId===recordId);
    if(!expected)throw conflict();
    return {recordId,sourceRevision:expected.expectedRevision,sourceDataHash:expected.sourceDataHash,sourceProvider:expected.sourceProvider,sourceExternalId:expected.sourceExternalId,code,label};
  };
  return [...definitions.map(item=>({...proof(item.recordId,item.code,item.label),kind:'symptom-definition' as const,definitionId:item.definitionId})),...links.map(item=>({...proof(item.recordId,item.code,item.label),kind:'event-symptom' as const,eventId:item.eventId}))];
}

/** Internal, explicitly reviewed reconciliation; never exposed as a generic browser write.
 * Definitions and source rows are not dated observations. A successful receipt is
 * the trusted mapping record; imported JSON is never used to conceal review rows.
 */
export async function applyReviewedSymptomReconciliation(userId:string,raw:unknown):Promise<SymptomReconciliationResult>{
  const parsed=reviewedSymptomPlanSchema.safeParse(raw);
  if(!parsed.success)throw new HttpError(400,'INVALID_REVIEW','En fullstendig gjennomgått mapping kreves.');
  const plan=parsed.data;
  if(plan.ownerId!==userId)throw new HttpError(403,'OWNER_MISMATCH','Gjennomgangen gjelder en annen eier.');
  const inputHash=reconciliationDataHash(plan);
  return await getDb().begin(async tx=>{
    const [profile]=await tx`select user_id from public.profiles where user_id=${userId} for update`;
    if(!profile)throw new HttpError(404,'ACCOUNT_MISSING','Kontoen finnes ikke.');
    const [receipt]=await tx`select operation,result from private.request_receipts where user_id=${userId} and request_id=${plan.planId}`;
    if(receipt&&(receipt.operation!=='symptom_reconcile'||receipt.result.inputHash!==inputHash))throw conflict();
    const sources=new Map<string,Row>();
    // Validate and lock the complete source group before writing the first definition.
    for(const expected of [...plan.definitions,...plan.links].sort((a,b)=>a.recordId.localeCompare(b.recordId))){
      const [row]=await tx`select * from public.clinical_records where user_id=${userId} and id=${expected.recordId} for update`;
      if(!row||row.import_conflict||Number(row.revision)!==expected.expectedRevision||row.source_provider!==expected.sourceProvider||row.external_id!==expected.sourceExternalId||reconciliationDataHash(row.data)!==expected.sourceDataHash)throw conflict();
      sources.set(expected.recordId,row);
    }
    if(receipt){
      const saved=receipt.result as SymptomReconciliationResult;
      if(!Array.isArray(saved.definitions)||!Array.isArray(saved.links)||saved.definitions.length!==plan.definitions.length||saved.links.length!==plan.links.length)throw conflict();
      // A replay may upgrade a historical receipt's proof, but never bless later
      // source edits or reapply symptoms to a changed target.
      for(const definition of saved.definitions){
        const expected=plan.definitions.find(item=>item.recordId===definition.recordId);
        const [target]=await tx`select id,code,label from public.symptom_definitions where user_id=${userId} and id=${definition.definitionId} for update`;
        if(!expected||!target||target.code!==definition.code||target.label!==definition.label||normalized(expected.label)!==normalized(definition.label))throw conflict();
      }
      if(plan.event){
        const [target]=await tx`select * from public.health_events where user_id=${userId} and id=${plan.event.id} for update`;
        if(!target||!saved.event||saved.event.id!==plan.event.id||Number(target.revision)!==saved.event.revision||target.source?.provider!==plan.event.sourceProvider||target.source?.externalId!==plan.event.sourceExternalId||eventReconciliationContentHash(target)!==eventReconciliationContentHash(saved.event))throw conflict();
      }
      for(const link of saved.links){
        const expected=plan.links.find(item=>item.recordId===link.recordId);
        const definition=expected&&saved.definitions.find(item=>item.recordId===plan.definitions.find(item=>item.code===expected.code)?.recordId);
        if(!expected||!definition||link.eventId!==plan.event?.id||link.code!==definition.code||link.label!==definition.label)throw conflict();
      }
      const mappings=provenMappings(plan,saved.definitions,saved.links);
      if(reconciliationDataHash(saved.mappings)!==reconciliationDataHash(mappings))await tx`update private.request_receipts set result=${tx.json(JSON.parse(JSON.stringify({...saved,mappings})))} where user_id=${userId} and request_id=${plan.planId} and operation='symptom_reconcile'`;
      return {...saved,mappings,replayed:true};
    }
    let current:HealthEvent|undefined;
    if(plan.event){
      const [row]=await tx`select * from public.health_events where user_id=${userId} and id=${plan.event.id} for update`;
      if(!row||Number(row.revision)!==plan.event.expectedRevision||row.source?.provider!==plan.event.sourceProvider||row.source?.externalId!==plan.event.sourceExternalId||eventReconciliationContentHash(row)!==plan.event.contentHash)throw conflict();
      current=eventView(row);
    }
    for(const definition of plan.definitions){const row=sources.get(definition.recordId)!;if(collection(row)!=='symptom'||(row.data as Row).date!=null||typeof original(row).id!=='number')throw conflict();}
    for(const link of plan.links){
      const row=sources.get(link.recordId)!,old=original(row),definition=plan.definitions.find(item=>item.code===link.code);
      if(!definition||collection(row)!=='illness_symptom'||old.illness_id!==link.legacyIllnessId||old.symptom_id!==link.legacySymptomId||original(sources.get(definition.recordId)!).id!==link.legacySymptomId||!plan.event?.sourceExternalId.endsWith(`:illness_episode:${link.legacyIllnessId}`)||!validDate(old.start_date)||(old.end_date!=null&&(!validDate(old.end_date)||old.end_date<old.start_date)))throw conflict();
      if(current&&(old.start_date<current.startDate||(current.endDate&&old.start_date>current.endDate)))throw conflict();
    }
    const definitions:SymptomReconciliationResult['definitions']=[];
    for(const definition of plan.definitions){
      const existing=await tx`select id,code,label from public.symptom_definitions where user_id=${userId} and (code=${definition.code} or lower(btrim(label))=lower(btrim(${definition.label}))) for update`;
      if(existing.length>1||(existing[0]&&normalized(String(existing[0].label))!==normalized(definition.label)))throw conflict();
      const row=existing[0]??(await tx`insert into public.symptom_definitions(user_id,code,label,source_clinical_record_id) values(${userId},${definition.code},${definition.label},${definition.recordId}) returning id,code,label`)[0];
      definitions.push({recordId:definition.recordId,definitionId:String(row.id),code:String(row.code),label:String(row.label)});
    }
    const links:SymptomReconciliationResult['links']=[];
    let event=current;
    if(current&&plan.links.length){
      const symptoms=[...(current.symptoms??[])];
      for(const link of plan.links){
        const old=original(sources.get(link.recordId)!),definition=definitions[plan.definitions.findIndex(item=>item.code===link.code)];
        if(symptoms.some(item=>item.code===definition.code||normalized(item.label)===normalized(definition.label)))throw conflict();
        const startedOn=String(old.start_date),stoppedOn=old.end_date==null?null:String(old.end_date),originalSeverity=old.severity??null;
        const notes=[`Historisk startdato: ${startedOn}.`,stoppedOn?`Historisk sluttdato: ${stoppedOn}.`:'Sluttdato er ukjent.',originalSeverity==null?'Opprinnelig styrke er ikke oppgitt.':`Opprinnelig styrke: ${String(originalSeverity)} (skala uavklart; ikke tolket som 1–5).`].join(' ');
        symptoms.push({code:definition.code,label:definition.label,severity:null,notes});
        links.push({recordId:link.recordId,eventId:current.id,code:definition.code,label:definition.label,startedOn,stoppedOn,originalSeverity,severityScale:'unconfirmed'});
      }
      event=await updateHealthEventWithInsightsTx(tx,userId,current.id,{type:current.type,title:current.title,startDate:current.startDate,endDate:current.endDate,notes:current.notes,symptoms,factors:current.factors??[],actions:current.actions??[],expectedRevision:plan.event!.expectedRevision,requestId:plan.planId});
    }
    const mappings=provenMappings(plan,definitions,links);
    const result:SymptomReconciliationResult={inputHash,definitions,links,mappings,...(event?{event}:{}),replayed:false};
    await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${plan.planId},'symptom_reconcile',${tx.json(JSON.parse(JSON.stringify(result)))})`;
    return result;
  }) as SymptomReconciliationResult;
}
