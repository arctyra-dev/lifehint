import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { workoutExerciseSchema } from './workouts';
import { reconciliationDataHash } from '../lib/reconciliation-hash';

export const legacyProgramRowSchema=z.object({
  id:z.number().int().positive(),week:z.number().int().positive(),session:z.number().int().positive(),session_order:z.number().int().positive(),
  exercise_name:z.string().trim().min(1).max(160),session_focus:z.string().nullable(),body_part:z.string().nullable(),
  set_count:z.number().int().nonnegative().nullable(),rep_min:z.number().int().nonnegative().nullable(),rep_max:z.number().int().nonnegative().nullable(),
  duration_low_min:z.string().nullable(),duration_high_min:z.string().nullable(),length_meter:z.string().nullable(),
  warm_up:z.boolean().nullable(),drop:z.boolean().nullable(),note:z.string().nullable(),
}).passthrough();
const proofSchema=z.object({recordId:z.string().uuid(),expectedRevision:z.number().int().positive(),sourceProvider:z.literal('prototype'),sourceExternalId:z.string().min(1),sourceDataHash:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export type TrainingSourceProof=z.infer<typeof proofSchema>;
export const workoutContentSchema=z.object({name:z.string().trim().min(1).max(160),exercises:z.array(workoutExerciseSchema).min(1).max(80)}).strict();
export const trainingReconciliationPlanSchema=z.object({
  version:z.literal(1),planId:z.string().uuid(),ownerId:z.string().uuid(),reviewed:z.boolean(),
  remoteHash:z.string().regex(/^[a-f0-9]{64}$/),sourceRecords:z.array(proofSchema).max(4000),
  templates:z.array(z.object({templateId:z.string().uuid(),week:z.number().int().positive(),session:z.number().int().positive(),content:workoutContentSchema,contentHash:z.string().regex(/^[a-f0-9]{64}$/),sources:z.array(proofSchema).min(1).max(80)}).strict()).max(1000),
}).strict();
export type TrainingReconciliationPlan=z.infer<typeof trainingReconciliationPlanSchema>;
export interface LegacyClinicalSource {id:string;user_id?:string;revision:number;source_provider:string;external_id:string;kind:string;manual_override?:boolean;import_conflict?:unknown;data:Record<string,unknown>}
export const trainingRemoteHash=(rows:unknown[])=>reconciliationDataHash(rows.map(row=>z.record(z.string(),z.unknown()).parse(row)).sort((a,b)=>Number(a.id)-Number(b.id)));
export function trainingSourceProof(row:LegacyClinicalSource):TrainingSourceProof{return proofSchema.parse({recordId:row.id,expectedRevision:row.revision,sourceProvider:row.source_provider,sourceExternalId:row.external_id,sourceDataHash:reconciliationDataHash(row.data)});}
export function legacyWorkoutExercise(raw:unknown){
  const row=legacyProgramRowSchema.parse(raw),lines:string[]=[];
  const text=(label:string,value:unknown)=>{if(value!==null&&value!==undefined&&value!=='')lines.push(`${label}: ${String(value)}`);};
  text('Fokus i kilden',row.session_focus);text('Kroppsdel',row.body_part);text('Sett',row.set_count);
  text('Repetisjoner fra',row.rep_min);text('Repetisjoner til',row.rep_max);
  text('Varighet fra (minutter, kildeverdi)',row.duration_low_min);text('Varighet til (minutter, kildeverdi)',row.duration_high_min);text('Lengde (meter, kildeverdi)',row.length_meter);
  text('Oppvarming',row.warm_up===null?null:row.warm_up?'Ja':'Nei');text('Droppsett (kildeverdi)',row.drop===null?null:row.drop?'Ja':'Nei');text('Merknad',row.note);
  return workoutExerciseSchema.parse({name:row.exercise_name,description:lines.join('\n')});
}
export function legacyWorkoutContent(raw:unknown[]){
  const rows=raw.map(row=>legacyProgramRowSchema.parse(row)).sort((a,b)=>a.session_order-b.session_order);
  if(!rows.length||rows.some(row=>row.week!==rows[0].week||row.session!==rows[0].session)||new Set(rows.map(row=>row.session_order)).size!==rows.length)throw new Error('Ambiguous legacy workout group');
  return workoutContentSchema.parse({name:`Uke ${rows[0].week} – økt ${rows[0].session}`,exercises:rows.map(legacyWorkoutExercise)});
}
export function makeLegacyWorkoutPlan(ownerId:string,locals:LegacyClinicalSource[],remote:unknown[]){
  const skipped:Array<{week:unknown;session:unknown;rows:number;reason:string}>=[],groups=new Map<string,Record<string,unknown>[]>();
  const remoteRows=remote.map(row=>z.record(z.string(),z.unknown()).parse(row));
  if(new Set(remoteRows.map(row=>row.id)).size!==remoteRows.length)throw new Error('Duplicate remote source identities');
  for(const row of remoteRows){const key=JSON.stringify([row.week,row.session]);const list=groups.get(key)??[];list.push(row);groups.set(key,list);}
  const templates:TrainingReconciliationPlan['templates']=[];
  for(const group of groups.values()){
    try{
      const content=legacyWorkoutContent(group),ordered=[...group].sort((a,b)=>Number(a.session_order)-Number(b.session_order));
      const sources=ordered.map(raw=>{
        const matching=locals.filter(row=>row.external_id.endsWith(`:4_week_program:${raw.id}`));
        if(matching.length!==1)throw new Error('Missing or ambiguous local source');
        const row=matching[0],details=row.data.details as {collection?:string;original?:unknown}|undefined;
        if(row.kind!=='archive'||row.manual_override||row.import_conflict||details?.collection!=='4_week_program'||reconciliationDataHash(details.original)!==reconciliationDataHash(raw)||row.data.name!==raw.exercise_name||row.data.notes!==(raw.note??'')||row.data.date!=null)throw new Error('Changed or corrected local source');
        return trainingSourceProof(row);
      });
      templates.push({templateId:randomUUID(),week:Number(group[0].week),session:Number(group[0].session),content,contentHash:reconciliationDataHash(content),sources});
    }catch{skipped.push({week:group[0].week,session:group[0].session,rows:group.length,reason:'Uavklart rekkefølge, kildeendring, manuell rettelse eller felt som krever gjennomgang.'});}
  }
  const plan=trainingReconciliationPlanSchema.parse({version:1,planId:randomUUID(),ownerId,reviewed:false,remoteHash:trainingRemoteHash(remote),sourceRecords:locals.map(trainingSourceProof).sort((a,b)=>a.recordId.localeCompare(b.recordId)),templates:templates.sort((a,b)=>a.week-b.week||a.session-b.session)});
  return {plan,skipped};
}
