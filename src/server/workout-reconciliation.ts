import 'server-only';
import { z } from 'zod';
import { getDb } from './db';
import { HttpError } from './validation';
import { legacyWorkoutContent,legacyWorkoutExercise,trainingReconciliationPlanSchema,trainingRemoteHash,trainingSourceProof,type LegacyClinicalSource } from '../domain/legacy-workouts';
import { reconciliationDataHash } from '../lib/reconciliation-hash';

const operation='workout_reconcile_v1';
const mappingSchema=z.object({kind:z.literal('workout-exercise'),recordId:z.string().uuid(),sourceRevision:z.number().int().positive(),sourceProvider:z.literal('prototype'),sourceExternalId:z.string().min(1),sourceDataHash:z.string().regex(/^[a-f0-9]{64}$/),templateId:z.string().uuid(),contentHash:z.string().regex(/^[a-f0-9]{64}$/),exerciseIndex:z.number().int().min(0).max(79)}).strict();
export const trainingReconciliationReceiptSchema=z.object({version:z.literal(1),inputHash:z.string().regex(/^[a-f0-9]{64}$/),remoteHash:z.string().regex(/^[a-f0-9]{64}$/),mappings:z.array(mappingSchema).max(4000)}).strict().superRefine((result,ctx)=>{if(new Set(result.mappings.map(m=>m.recordId)).size!==result.mappings.length||new Set(result.mappings.map(m=>`${m.templateId}:${m.exerciseIndex}`)).size!==result.mappings.length)ctx.addIssue({code:'custom',message:'Duplicate proof'});});
export type TrainingReconciliationReceipt=z.infer<typeof trainingReconciliationReceiptSchema>;
const conflict=()=>new HttpError(409,'RECONCILIATION_CONFLICT','Kilden, gjennomgangen eller treningsøkten er endret. Lag et nytt forslag.');
const original=(row:LegacyClinicalSource)=>(row.data.details as {original?:Record<string,unknown>})?.original;

/** Internal reviewed data job, never a browser endpoint. All writes share one
 * owner-locked transaction; raw and clinical source rows remain untouched. */
export async function applyReviewedTrainingReconciliation(userId:string,raw:unknown,remote:unknown[]){
  const parsed=trainingReconciliationPlanSchema.safeParse(raw);
  if(!parsed.success||!parsed.data.reviewed)throw new HttpError(400,'INVALID_REVIEW','En gjennomgått mapping kreves.');
  const plan=parsed.data;if(plan.ownerId!==userId)throw new HttpError(403,'OWNER_MISMATCH','Gjennomgangen gjelder en annen eier.');
  if(trainingRemoteHash(remote)!==plan.remoteHash)throw conflict();
  const inputHash=reconciliationDataHash(plan);
  return getDb().begin(async tx=>{
    const [owner]=await tx`select user_id from public.profiles where user_id=${userId} for update`;if(!owner)throw new HttpError(404,'NOT_FOUND','Kontoen finnes ikke.');
    const sources=await tx`select * from public.clinical_records where user_id=${userId} and source_provider='prototype' and data->'details'->>'collection'='4_week_program' order by id for update`;
    const frozen=(sources as unknown as LegacyClinicalSource[]).map(trainingSourceProof).sort((a,b)=>a.recordId.localeCompare(b.recordId));
    if(reconciliationDataHash(frozen)!==reconciliationDataHash(plan.sourceRecords))throw conflict();
    const sourceMap=new Map(sources.map(row=>[String(row.id),row as unknown as LegacyClinicalSource]));
    const selected=new Set<string>();
    for(const template of plan.templates){
      const localRows=template.sources.map(proof=>{
        const row=sourceMap.get(proof.recordId);
        const old=row&&original(row);
        if(!row||!old||row.kind!=='archive'||row.manual_override||row.import_conflict||row.data.name!==old.exercise_name||row.data.notes!==(old.note??'')||row.data.date!=null||!row.external_id.endsWith(`:4_week_program:${old.id}`)||reconciliationDataHash(trainingSourceProof(row))!==reconciliationDataHash(proof)||selected.has(proof.recordId))throw conflict();
        selected.add(proof.recordId);return row;
      });
      const remoteRows=(remote as Record<string,unknown>[]).filter(r=>r.week===template.week&&r.session===template.session).sort((a,b)=>Number(a.session_order)-Number(b.session_order));
      if(reconciliationDataHash(localRows.map(original))!==reconciliationDataHash(remoteRows))throw conflict();
      let derived:ReturnType<typeof legacyWorkoutContent>;
      try{derived=legacyWorkoutContent(remoteRows);}catch{throw conflict();}
      if(reconciliationDataHash(derived)!==template.contentHash||reconciliationDataHash(template.content)!==template.contentHash)throw conflict();
    }
    const prior=await tx`select request_id,result from private.request_receipts where user_id=${userId} and operation=${operation}`;
    const replay=prior.find(r=>r.request_id===plan.planId);
    if(replay){
      const saved=trainingReconciliationReceiptSchema.safeParse(replay.result);
      const expectedMappings=plan.templates.flatMap(template=>template.sources.map((source,exerciseIndex)=>({kind:'workout-exercise',recordId:source.recordId,sourceRevision:source.expectedRevision,sourceProvider:source.sourceProvider,sourceExternalId:source.sourceExternalId,sourceDataHash:source.sourceDataHash,templateId:template.templateId,contentHash:template.contentHash,exerciseIndex})));
      if(!saved.success||saved.data.inputHash!==inputHash||reconciliationDataHash(saved.data.mappings)!==reconciliationDataHash(expectedMappings))throw conflict();
      for(const template of plan.templates){const [target]=await tx`select name,exercises from public.workout_templates where user_id=${userId} and id=${template.templateId}`;if(!target||reconciliationDataHash(target)!==template.contentHash)throw conflict();}
      return {...saved.data,replayed:true};
    }
    const [usedRequest]=await tx`select request_id from private.request_receipts where user_id=${userId} and request_id=${plan.planId}`;if(usedRequest)throw conflict();
    for(const previous of prior){const saved=trainingReconciliationReceiptSchema.safeParse(previous.result);if(saved.success&&saved.data.mappings.some(m=>selected.has(m.recordId)))throw conflict();}
    const current=await tx`select name,exercises from public.workout_templates where user_id=${userId}`;
    if(current.some(t=>plan.templates.some(p=>reconciliationDataHash(t)===p.contentHash)))throw conflict();
    const mappings:TrainingReconciliationReceipt['mappings']=[];
    for(const template of plan.templates){
      await tx`insert into public.workout_templates(id,user_id,name,exercises) values(${template.templateId},${userId},${template.content.name},${tx.json(template.content.exercises)})`;
      template.sources.forEach((source,exerciseIndex)=>mappings.push({kind:'workout-exercise',recordId:source.recordId,sourceRevision:source.expectedRevision,sourceProvider:source.sourceProvider,sourceExternalId:source.sourceExternalId,sourceDataHash:source.sourceDataHash,templateId:template.templateId,contentHash:template.contentHash,exerciseIndex}));
    }
    const result=trainingReconciliationReceiptSchema.parse({version:1,inputHash,remoteHash:plan.remoteHash,mappings});
    await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${plan.planId},${operation},${tx.json(result)})`;
    return {...result,replayed:false};
  });
}

export async function getReviewedWorkoutMappings(userId:string,sources:LegacyClinicalSource[]){
  const db=getDb();const [receipts,templates]=await Promise.all([
    db`select result from private.request_receipts where user_id=${userId} and operation=${operation}`,
    db`select id,name,exercises from public.workout_templates where user_id=${userId}`,
  ]);
  const sourceMap=new Map(sources.map(row=>[row.id,row]));
  const targetMap=new Map(templates.map(row=>[String(row.id),row]));
  const valid=new Map<string,{kind:'workout-exercise';templateId:string;exerciseIndex:number}>();
  for(const receipt of receipts){
    const parsed=trainingReconciliationReceiptSchema.safeParse(receipt.result);if(!parsed.success)continue;
    for(const proof of parsed.data.mappings){
      const source=sourceMap.get(proof.recordId),template=targetMap.get(proof.templateId);
      if(!source||source.user_id!==userId||!template||source.import_conflict||Number(source.revision)!==proof.sourceRevision||source.source_provider!==proof.sourceProvider||source.external_id!==proof.sourceExternalId||reconciliationDataHash(source.data)!==proof.sourceDataHash||reconciliationDataHash({name:template.name,exercises:template.exercises})!==proof.contentHash)continue;
      try{if(reconciliationDataHash(legacyWorkoutExercise(original(source)))!==reconciliationDataHash(template.exercises[proof.exerciseIndex]))continue;}catch{continue;}
      valid.set(proof.recordId,{kind:'workout-exercise',templateId:proof.templateId,exerciseIndex:proof.exerciseIndex});
    }
  }
  return valid;
}
