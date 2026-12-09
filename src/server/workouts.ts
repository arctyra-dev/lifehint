import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { withUser, type Transaction } from "./db";
import { HttpError } from "./validation";
import { workoutCreateSchema, workoutArchiveSchema, activityWorkoutInputSchema, type WorkoutCreateInput, type WorkoutArchiveInput, type ActivityWorkoutInput, type WorkoutTemplate, type WorkoutTemplateSummary, type ActivityWorkout, type WorkoutDetail } from "../domain/workouts";
import { workoutProgramCreateSchema, workoutProgramUpdateSchema, workoutProgramMembershipSchema, type WorkoutProgram, type WorkoutProgramCreateInput, type WorkoutProgramUpdateInput, type WorkoutProgramMembershipInput } from "../domain/workouts";
import { workoutExerciseOrderSchema,type WorkoutExerciseOrderInput } from "../domain/workouts";
import {appendWorkoutVersionTx} from "./workout-versions";
import {syncActivityWorkoutExecutionTx} from "./workout-executions";
import {buildWorkoutPreview} from "../domain/workout-preview";
import {workoutProgramOrderSchema,type WorkoutProgramOrderInput} from "../domain/workout-program-order";

type Row = Record<string, unknown>;
const iso = (value: unknown) => new Date(value as string).toISOString();
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const conflict = () => new HttpError(409,"REVISION_CONFLICT","Valget er endret. Hent nyeste versjon før du lagrer.");
async function lockOwner(tx: Transaction, userId: string) {
  const [owner] = await tx`select user_id from public.profiles where user_id=${userId} for update`;
  if (!owner) throw new HttpError(404,"NOT_FOUND","Kontoen finnes ikke.");
}
async function receipt(tx: Transaction, userId: string, requestId: string, operation: string, input: unknown) {
  const [row] = await tx`select operation,result from private.request_receipts where user_id=${userId} and request_id=${requestId}`;
  if (row && (row.operation!==operation || row.result.fingerprint!==fingerprint(input))) throw new HttpError(409,"REQUEST_CONFLICT","Forespørselen er allerede brukt til et annet valg.");
  return row?.result as {templateId?:string;activityId?:string;programId?:string} | undefined;
}
async function saveReceipt(tx: Transaction,userId:string,requestId:string,operation:string,input:unknown,result:Record<string,string>) {
  await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${requestId},${operation},${tx.json({...result,fingerprint:fingerprint(input)})})`;
}
const summary = (r: Row): WorkoutTemplateSummary => ({id:String(r.id),name:String(r.name),versionId:String(r.version_id??r.current_version_id),versionNumber:Number(r.version_number??1),archived:!!r.archived_at,revision:Number(r.revision),createdAt:iso(r.created_at),knownAt:iso(r.known_at),executionCount:Number(r.execution_count??0),programId:r.program_id?String(r.program_id):null,programName:r.program_name?String(r.program_name):null,programArchived:!!r.program_archived_at,...(r.format==null?{}:{format:r.format as WorkoutTemplate["format"]}),...(r.exercise_order==null?{}:{exerciseOrder:r.exercise_order as number[]})});
const program = (r: Row): WorkoutProgram => ({id:String(r.id),name:String(r.name),archived:!!r.archived_at,revision:Number(r.revision),createdAt:iso(r.created_at),knownAt:iso(r.known_at)});
async function programRow(tx:Transaction,userId:string,id:string) {
  const [row]=await tx`select * from public.workout_programs where user_id=${userId} and id=${id}`;
  if(!row)throw new HttpError(404,"NOT_FOUND","Treningsoppsettet finnes ikke.");
  return row;
}
async function requireActiveProgram(tx:Transaction,userId:string,id:string) {
  const row=await programRow(tx,userId,id);
  if(row.archived_at)throw new HttpError(400,"PROGRAM_ARCHIVED","Treningsoppsettet er arkivert. Åpne det igjen før du legger til økter.");
}
async function listWorkoutProgramsTx(tx:Transaction,userId:string):Promise<WorkoutProgram[]> {
  return (await tx`select p.* from public.workout_programs p left join public.workout_program_positions o on o.user_id=p.user_id and o.program_id=p.id where p.user_id=${userId} order by o.position asc nulls last,p.name,p.id`).map(program);
}
export async function listWorkoutPrograms(userId:string):Promise<WorkoutProgram[]> {
  return withUser(userId,tx=>listWorkoutProgramsTx(tx,userId));
}
export async function setWorkoutProgramOrder(userId:string,raw:WorkoutProgramOrderInput):Promise<WorkoutProgram[]> {
  const input=workoutProgramOrderSchema.parse(raw),operation="workout-program:order";
  return withUser(userId,async tx=>{
    await lockOwner(tx,userId);
    const replay=await receipt(tx,userId,input.requestId,operation,input);
    const current=await listWorkoutProgramsTx(tx,userId);
    // A late retry acknowledges the original write without overwriting newer choices.
    if(replay)return current;
    if(input.expectedOrder.length!==current.length||input.expectedOrder.some((id,index)=>id!==current[index].id))throw conflict();
    const owned=new Set(current.map(row=>row.id));
    if(input.programIds.length!==owned.size||input.programIds.some(id=>!owned.has(id)))throw new HttpError(400,"INVALID_PROGRAM_ORDER","Rekkefølgen må inneholde hvert treningsoppsett én gang. Hent listen på nytt.");
    if(input.programIds.length){
      const positions=input.programIds.map((programId,position)=>({user_id:userId,program_id:programId,position}));
      await tx`insert into public.workout_program_positions ${tx(positions,"user_id","program_id","position")} on conflict(user_id,program_id) do update set position=excluded.position,known_at=clock_timestamp() where workout_program_positions.position is distinct from excluded.position`;
    }
    await saveReceipt(tx,userId,input.requestId,operation,input,{});
    return listWorkoutProgramsTx(tx,userId);
  });
}
export async function createWorkoutProgram(userId:string,raw:WorkoutProgramCreateInput):Promise<WorkoutProgram> {
  return withUser(userId,tx=>createWorkoutProgramTx(tx,userId,raw));
}
export async function createWorkoutProgramTx(tx:Transaction,userId:string,raw:WorkoutProgramCreateInput):Promise<WorkoutProgram> {
  const input=workoutProgramCreateSchema.parse(raw);
  await lockOwner(tx,userId);
  const replay=await receipt(tx,userId,input.requestId,"workout-program:create",input);
  if(replay)return program(await programRow(tx,userId,replay.programId!));
  const [row]=await tx`insert into public.workout_programs(user_id,name) values(${userId},${input.name}) returning *`;
  await saveReceipt(tx,userId,input.requestId,"workout-program:create",input,{programId:row.id});
  return program(row);
}
export async function updateWorkoutProgram(userId:string,id:string,raw:WorkoutProgramUpdateInput):Promise<WorkoutProgram> {
  return withUser(userId,tx=>updateWorkoutProgramTx(tx,userId,id,raw));
}
export async function updateWorkoutProgramTx(tx:Transaction,userId:string,id:string,raw:WorkoutProgramUpdateInput):Promise<WorkoutProgram> {
  const input=workoutProgramUpdateSchema.parse(raw),operation=`workout-program:update:${id}`;
  await lockOwner(tx,userId);
  const replay=await receipt(tx,userId,input.requestId,operation,input);
  const row=await programRow(tx,userId,id);
  if(replay)return program(row);
  if(Number(row.revision)!==input.expectedRevision)throw conflict();
  const name=input.name??row.name, archived=input.archived??!!row.archived_at;
  if(name!==row.name||archived!==!!row.archived_at)await tx`update public.workout_programs set name=${name},archived_at=${archived?(row.archived_at??new Date()):null} where user_id=${userId} and id=${id}`;
  await saveReceipt(tx,userId,input.requestId,operation,input,{programId:id});
  return program(await programRow(tx,userId,id));
}
export async function setWorkoutTemplateProgram(userId:string,id:string,raw:WorkoutProgramMembershipInput):Promise<WorkoutTemplate> {
  return withUser(userId,tx=>setWorkoutTemplateProgramTx(tx,userId,id,raw));
}
export async function setWorkoutTemplateProgramTx(tx:Transaction,userId:string,id:string,raw:WorkoutProgramMembershipInput):Promise<WorkoutTemplate> {
  const input=workoutProgramMembershipSchema.parse(raw),operation=`workout:program:${id}`;
  await lockOwner(tx,userId);
  const replay=await receipt(tx,userId,input.requestId,operation,input);
  const row=await templateRow(tx,userId,id);
  if(replay)return full(row);
  if(Number(row.revision)!==input.expectedRevision)throw conflict();
  if(input.programId!==row.program_id){
    if(input.programId)await requireActiveProgram(tx,userId,input.programId);
    await tx`update public.workout_templates set program_id=${input.programId} where user_id=${userId} and id=${id}`;
  }
  await saveReceipt(tx,userId,input.requestId,operation,input,{templateId:id});
  return full(await templateRow(tx,userId,id));
}
async function templateRow(tx:Transaction,userId:string,id:string) {
  const [row]=await tx`select t.*,t.name as original_name,t.exercises as original_exercises,t.format as original_format,t.exercise_order as original_order,v.name,v.exercises,v.format,v.exercise_order,v.id as version_id,v.version as version_number,p.name as program_name,p.archived_at as program_archived_at, (select count(*) from public.activity_workout_links l join public.activities a on a.user_id=l.user_id and a.id=l.activity_id where l.user_id=t.user_id and l.template_id=t.id and a.source_provider='garmin' and l.execution_id is null)+(select count(*) from public.workout_executions e where e.user_id=t.user_id and e.template_id=t.id and e.deleted_at is null) as execution_count from public.workout_templates t join public.workout_versions v on v.user_id=t.user_id and v.id=t.current_version_id left join public.workout_programs p on p.user_id=t.user_id and p.id=t.program_id where t.user_id=${userId} and t.id=${id}`;
  if(!row)throw new HttpError(404,"NOT_FOUND","Treningsøkten finnes ikke.");
  return row;
}
export async function setWorkoutExerciseOrder(userId:string,id:string,raw:WorkoutExerciseOrderInput):Promise<WorkoutTemplate> {
  return withUser(userId,tx=>setWorkoutExerciseOrderTx(tx,userId,id,raw));
}
export async function setWorkoutExerciseOrderTx(tx:Transaction,userId:string,id:string,raw:WorkoutExerciseOrderInput):Promise<WorkoutTemplate> {
  const input=workoutExerciseOrderSchema.parse(raw),operation=`workout:order:${id}`;
  await lockOwner(tx,userId);
  const replay=await receipt(tx,userId,input.requestId,operation,input);
  const row=await templateRow(tx,userId,id);
  if(replay)return full(row);
  if(Number(row.revision)!==input.expectedRevision)throw conflict();
  if(row.archived_at||row.program_archived_at)throw new HttpError(400,"TEMPLATE_ARCHIVED","Åpne økten og treningsoppsettet før du endrer rekkefølgen.");
  if(input.exerciseOrder.length!==(row.exercises as unknown[]).length)throw new HttpError(400,"INVALID_EXERCISE_ORDER","Rekkefølgen må inneholde hver øvelse én gang. Hent økten på nytt.");
  // Keep original JSON indices stable for review proofs and source fingerprints.
  const order=input.exerciseOrder.every((index,position)=>index===position)?null:input.exerciseOrder;
  if(JSON.stringify(order)!==JSON.stringify(row.exercise_order))await appendWorkoutVersionTx(tx,userId,id,{name:row.name,exercises:row.exercises,format:row.format??undefined,exerciseOrder:order??undefined},"order");
  await saveReceipt(tx,userId,input.requestId,operation,input,{templateId:id});
  return full(await templateRow(tx,userId,id));
}
const full = (r:Row):WorkoutTemplate => ({...summary(r),exercises:r.exercises as WorkoutTemplate["exercises"]});
export async function listWorkoutTemplates(userId:string):Promise<WorkoutTemplateSummary[]> {
  return withUser(userId,async tx=>{
    const rows=await tx`select t.id,v.name,t.current_version_id,v.version as version_number,t.archived_at,t.revision,t.created_at,t.known_at,t.program_id,v.format,v.exercise_order,v.exercises,p.name as program_name,p.archived_at as program_archived_at,count(a.id) filter(where l.execution_id is null)+(select count(*) from public.workout_executions e where e.user_id=t.user_id and e.template_id=t.id and e.deleted_at is null) as execution_count from public.workout_templates t join public.workout_versions v on v.user_id=t.user_id and v.id=t.current_version_id left join public.workout_programs p on p.user_id=t.user_id and p.id=t.program_id left join public.activity_workout_links l on l.user_id=t.user_id and l.template_id=t.id left join public.activities a on a.user_id=l.user_id and a.id=l.activity_id and a.source_provider='garmin' where t.user_id=${userId} group by t.id,p.id,v.id order by execution_count desc,v.name,t.id`;
    return rows.map(row=>({...summary(row),...buildWorkoutPreview(row.exercises as WorkoutTemplate["exercises"], row.exercise_order == null ? undefined : row.exercise_order as number[])}));
  });
}
export async function createWorkoutTemplate(userId:string,raw:WorkoutCreateInput):Promise<WorkoutTemplate> {
  return withUser(userId,tx=>createWorkoutTemplateTx(tx,userId,raw));
}
export async function createWorkoutTemplateTx(tx:Transaction,userId:string,raw:WorkoutCreateInput):Promise<WorkoutTemplate> {
  const input=workoutCreateSchema.parse(raw);
  await lockOwner(tx,userId);
  const replay=await receipt(tx,userId,input.requestId,"workout:create",input);
  if(replay)return full(await templateRow(tx,userId,replay.templateId!));
  if(input.programId)await requireActiveProgram(tx,userId,input.programId);
  const exercises=[];
  for(const exercise of input.exercises){
    if(!exercise.exerciseId){exercises.push(exercise);continue;}
    const [catalogue]=await tx`select name from public.exercises where id=${exercise.exerciseId}`;
    if(!catalogue)throw new HttpError(404,"EXERCISE_NOT_FOUND","Øvelsen finnes ikke. Velg en øvelse fra biblioteket på nytt.");
    exercises.push({...exercise,name:String(catalogue.name)});
  }
  const [row]=await tx`insert into public.workout_templates(user_id,name,exercises,program_id,format) values(${userId},${input.name},${tx.json(exercises)},${input.programId??null},${input.format?tx.json(input.format):null}) returning *`;
  await saveReceipt(tx,userId,input.requestId,"workout:create",input,{templateId:row.id});
  return full(await templateRow(tx,userId,row.id));
}
export async function renameWorkoutTemplateTx(
  tx:Transaction,userId:string,id:string,input:{name:string;expectedRevision:number;requestId:string},
):Promise<WorkoutTemplate> {
  await lockOwner(tx,userId);
  const operation=`workout:rename:${id}`;
  const replay=await receipt(tx,userId,input.requestId,operation,input);
  const current=full(await templateRow(tx,userId,id));
  if(replay)return current;
  if(current.revision!==input.expectedRevision)throw conflict();
  if(current.archived||current.programArchived)throw new HttpError(400,"TEMPLATE_ARCHIVED","Åpne økten og treningsoppsettet før du endrer navnet.");
  await appendWorkoutVersionTx(tx,userId,id,{
    name:input.name,exercises:current.exercises,format:current.format,exerciseOrder:current.exerciseOrder,
  },"edited");
  await saveReceipt(tx,userId,input.requestId,operation,input,{templateId:id});
  return full(await templateRow(tx,userId,id));
}
export async function archiveWorkoutTemplate(userId:string,id:string,raw:WorkoutArchiveInput):Promise<WorkoutTemplate> {
  return withUser(userId,tx=>archiveWorkoutTemplateTx(tx,userId,id,raw));
}
export async function archiveWorkoutTemplateTx(tx:Transaction,userId:string,id:string,raw:WorkoutArchiveInput):Promise<WorkoutTemplate> {
  const input=workoutArchiveSchema.parse(raw),operation=`workout:archive:${id}`;
  await lockOwner(tx,userId);
  const replay=await receipt(tx,userId,input.requestId,operation,input);
  const row=await templateRow(tx,userId,id);
  if(replay)return full(row);
  if(row.revision!==input.expectedRevision)throw conflict();
  if(!!row.archived_at!==input.archived)await tx`update public.workout_templates set archived_at=${input.archived?new Date():null} where user_id=${userId} and id=${id}`;
  await saveReceipt(tx,userId,input.requestId,operation,input,{templateId:id});
  return full(await templateRow(tx,userId,id));
}
export async function getActivityWorkoutTx(tx:Transaction,userId:string,activityId:string):Promise<ActivityWorkout> {
  const [row]=await tx`select l.*,v.name,v.version,t.archived_at,p.archived_at as program_archived_at from public.activity_workout_links l left join public.workout_templates t on t.user_id=l.user_id and t.id=l.template_id left join public.workout_versions v on v.user_id=l.user_id and v.template_id=l.template_id and v.id=l.version_id left join public.workout_programs p on p.user_id=t.user_id and p.id=t.program_id where l.user_id=${userId} and l.activity_id=${activityId}`;
  return {templateId:row?.template_id??null,templateName:row?.name??null,archived:!!row?.archived_at||!!row?.program_archived_at,revision:row?Number(row.revision):0,knownAt:row?iso(row.known_at):null,...(row?.version_id?{versionId:row.version_id,versionNumber:Number(row.version),versionOrigin:row.version_origin}:{}),...(row?.execution_id?{executionId:row.execution_id}:{})};
}
export async function setActivityWorkout(userId:string,activityId:string,raw:ActivityWorkoutInput):Promise<ActivityWorkout> {
  return withUser(userId,tx=>setActivityWorkoutTx(tx,userId,activityId,raw));
}
export async function setActivityWorkoutTx(tx:Transaction,userId:string,activityId:string,raw:ActivityWorkoutInput):Promise<ActivityWorkout> {
  const input=activityWorkoutInputSchema.parse(raw),operation=`workout:link:${activityId}`;
  await lockOwner(tx,userId);
  const [activity]=await tx`select source_provider from public.activities where user_id=${userId} and id=${activityId} for update`;
  if(!activity)throw new HttpError(404,"NOT_FOUND","Aktiviteten finnes ikke.");
  if(activity.source_provider!=="garmin")throw new HttpError(400,"NOT_GARMIN","Velg en importert Garmin-aktivitet.");
  const replay=await receipt(tx,userId,input.requestId,operation,input);
  const current=await getActivityWorkoutTx(tx,userId,activityId);
  // Return current state on a late retry: never reapply or display an old choice.
  if(replay)return current;
  let versionId:string|null=null;
  if(input.templateId){
    const row=await templateRow(tx,userId,input.templateId);
    versionId=input.versionId??String(row.current_version_id);
    const [version]=await tx`select id from public.workout_versions where user_id=${userId} and template_id=${input.templateId} and id=${versionId}`;
    if(!version)throw new HttpError(404,"NOT_FOUND","Øktversjonen finnes ikke.");
    if((current.templateId!==input.templateId||current.versionId!==versionId)&&(row.archived_at||row.program_archived_at))throw new HttpError(400,"TEMPLATE_ARCHIVED","Treningsøkten er arkivert. Åpne den igjen før du kobler til aktiviteter.");
  }else if(input.versionId)throw new HttpError(400,"INVALID_VERSION","Velg en økt for versjonen.");
  if(current.revision!==input.expectedRevision)throw conflict();
  if(current.templateId!==input.templateId||current.versionId!==(versionId??undefined)){
    await syncActivityWorkoutExecutionTx(tx,userId,activityId,input.templateId,versionId);
    if(current.revision===0)await tx`insert into public.activity_workout_links(user_id,activity_id,template_id,version_id,version_origin) values(${userId},${activityId},${input.templateId},${versionId},${versionId?"selected":null})`;
    else await tx`update public.activity_workout_links set template_id=${input.templateId},version_id=${versionId},version_origin=${versionId?"selected":null},execution_id=case when ${input.templateId}::uuid is null then null else execution_id end where user_id=${userId} and activity_id=${activityId}`;
  }
  await saveReceipt(tx,userId,input.requestId,operation,input,{activityId});
  return getActivityWorkoutTx(tx,userId,activityId);
}
export async function getActivityWorkout(userId:string,activityId:string):Promise<ActivityWorkout> {
  return withUser(userId,async tx=>{
    const [activity]=await tx`select id from public.activities where user_id=${userId} and id=${activityId} and source_provider='garmin'`;
    if(!activity)throw new HttpError(404,"NOT_FOUND","Aktiviteten finnes ikke.");
    return getActivityWorkoutTx(tx,userId,activityId);
  });
}
export async function getWorkoutTemplate(userId:string,id:string,options:{limit?:number;cursor?:string;version?:string}={}):Promise<WorkoutDetail> {
  const limit=z.number().int().min(1).max(50).parse(options.limit??20);
  let cursor:{startAt:string;id:string}|null=null;
  if(options.cursor){try{cursor=z.object({startAt:z.string().datetime(),id:z.string().uuid()}).strict().parse(JSON.parse(Buffer.from(options.cursor,"base64url").toString("utf8")));}catch{throw new HttpError(400,"INVALID_CURSOR","Hent listen på nytt.");}}
  return withUser(userId,async tx=>{
    const row=await templateRow(tx,userId,id);
    if(options.version){
      if(options.version==="original"){
        const [first]=await tx`select id,version from public.workout_versions where user_id=${userId} and template_id=${id} order by version limit 1`;
        Object.assign(row,{name:row.original_name,exercises:row.original_exercises,format:row.original_format,exercise_order:row.original_order,version_id:first.id,version_number:first.version});
      }else{
        const versionId=z.string().uuid().parse(options.version);
        const [selected]=await tx`select * from public.workout_versions where user_id=${userId} and template_id=${id} and id=${versionId}`;
        if(!selected)throw new HttpError(404,"NOT_FOUND","Øktversjonen finnes ikke.");
        Object.assign(row,{name:selected.name,exercises:selected.exercises,format:selected.format,exercise_order:selected.exercise_order,version_id:selected.id,version_number:selected.version});
      }
    }
    const rows=await tx`select a.id,a.name,a.start_at,a.duration_seconds,a.local_time_zone,(a.start_at at time zone a.local_time_zone)::text as local_start from public.activity_workout_links l join public.activities a on a.user_id=l.user_id and a.id=l.activity_id where l.user_id=${userId} and l.template_id=${id} and a.source_provider='garmin' ${cursor?tx`and (a.start_at,a.id)<(${cursor.startAt}::timestamptz,${cursor.id}::uuid)`:tx``} order by a.start_at desc,a.id desc limit ${limit+1}`;
    const visible=rows.slice(0,limit),last=visible.at(-1);
    return {template:full(row),activities:visible.map(a=>({id:a.id,name:a.name,startAt:iso(a.start_at),durationSeconds:a.duration_seconds,localDate:a.local_start.slice(0,10),timeZone:a.local_time_zone})),nextCursor:rows.length>limit&&last?Buffer.from(JSON.stringify({startAt:iso(last.start_at),id:last.id})).toString("base64url"):null};
  });
}

/** Called inside the disconnect transaction, before Garmin activity cascades. */
export async function eraseGarminWorkoutReferencesTx(tx:Transaction,userId:string) {
  await tx`delete from public.source_revisions r where r.user_id=${userId} and r.record_table='activity_workout_links' and r.record_id in (select l.id from public.activity_workout_links l join public.activities a on a.user_id=l.user_id and a.id=l.activity_id where l.user_id=${userId} and a.source_provider='garmin')`;
  await tx`delete from private.request_receipts r where r.user_id=${userId} and r.operation like 'workout:link:%' and r.result->>'activityId' in (select id::text from public.activities where user_id=${userId} and source_provider='garmin')`;
}
