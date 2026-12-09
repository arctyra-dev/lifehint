import "server-only";
import {createHash} from "node:crypto";
import {z} from "zod";
import {withUser,type Transaction} from "./db";
import {HttpError} from "./validation";
import {workoutExecutionInputSchema,workoutExecutionUpdateSchema,workoutExecutionDeleteSchema,type WorkoutExecution,type WorkoutExecutionInput,type WorkoutExecutionUpdateInput,type WorkoutExecutionDeleteInput} from "../domain/workout-executions";

type Row=Record<string,unknown>;
const iso=(value:unknown)=>new Date(value as string).toISOString();
const fingerprint=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const conflict=()=>new HttpError(409,"REVISION_CONFLICT","Gjennomføringen er endret. Hent nyeste versjon før du lagrer.");
const present=(row:Row):WorkoutExecution=>({id:String(row.id),templateId:String(row.template_id),versionId:String(row.version_id),versionNumber:Number(row.version_number),templateName:String(row.template_name),observedAt:iso(row.observed_at),timeZone:String(row.time_zone),localDate:String(row.local_date),notes:String(row.notes),exercises:row.exercises as WorkoutExecution["exercises"],activityId:row.activity_id?String(row.activity_id):null,revision:Number(row.revision),createdAt:iso(row.created_at),knownAt:iso(row.known_at)});
async function lockOwner(tx:Transaction,userId:string){const [row]=await tx`select user_id from public.profiles where user_id=${userId} for update`;if(!row)throw new HttpError(404,"NOT_FOUND","Kontoen finnes ikke.");}
async function receipt(tx:Transaction,userId:string,requestId:string,operation:string,input:unknown){const [row]=await tx`select operation,result from private.request_receipts where user_id=${userId} and request_id=${requestId}`;if(row&&(row.operation!==operation||row.result.fingerprint!==fingerprint(input)))throw new HttpError(409,"REQUEST_CONFLICT","Forespørselen er allerede brukt til et annet valg.");return row?.result as {executionId:string}|undefined;}
async function saveReceipt(tx:Transaction,userId:string,requestId:string,operation:string,input:unknown,executionId:string){await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${requestId},${operation},${tx.json({executionId,fingerprint:fingerprint(input)})})`;}
async function rowTx(tx:Transaction,userId:string,id:string,includeDeleted=false){const [row]=await tx`select e.*,e.local_date::text as local_date,v.version as version_number,v.name as template_name,l.activity_id from public.workout_executions e join public.workout_versions v on v.user_id=e.user_id and v.template_id=e.template_id and v.id=e.version_id left join public.activity_workout_links l on l.user_id=e.user_id and l.execution_id=e.id where e.user_id=${userId} and e.id=${id} ${includeDeleted?tx``:tx`and e.deleted_at is null`}`;if(!row)throw new HttpError(404,"NOT_FOUND","Gjennomføringen finnes ikke.");return row;}
async function versionTx(tx:Transaction,userId:string,templateId:string,versionId:string,active:boolean){const [row]=await tx`select v.*,t.archived_at,p.archived_at as program_archived_at from public.workout_versions v join public.workout_templates t on t.user_id=v.user_id and t.id=v.template_id left join public.workout_programs p on p.user_id=t.user_id and p.id=t.program_id where v.user_id=${userId} and v.template_id=${templateId} and v.id=${versionId}`;if(!row)throw new HttpError(404,"NOT_FOUND","Øktversjonen finnes ikke.");if(active&&(row.archived_at||row.program_archived_at))throw new HttpError(400,"TEMPLATE_ARCHIVED","Treningsøkten er arkivert. Åpne den igjen før du registrerer trening.");return row;}
function validateActual(input:Pick<WorkoutExecutionInput,"observedAt"|"exercises">,version:Row){if(new Date(input.observedAt).getTime()>Date.now())throw new HttpError(400,"FUTURE_EXECUTION","Gjennomført trening kan ikke registreres i fremtiden.");if(input.exercises.some(e=>e.exerciseIndex>=(version.exercises as unknown[]).length))throw new HttpError(400,"INVALID_EXERCISE_INDEX","Øvelsen finnes ikke i den valgte øktversjonen.");}
async function associateTx(tx:Transaction,userId:string,executionId:string,templateId:string,versionId:string,activityId:string|null){
  if(activityId){
    const [activity]=await tx`select source_provider from public.activities where user_id=${userId} and id=${activityId}`;
    if(!activity)throw new HttpError(404,"NOT_FOUND","Aktiviteten finnes ikke.");
    if(activity.source_provider!=="garmin")throw new HttpError(400,"NOT_GARMIN","Velg en importert Garmin-aktivitet.");
    const [link]=await tx`select * from public.activity_workout_links where user_id=${userId} and activity_id=${activityId}`;
    if(link?.execution_id&&link.execution_id!==executionId)throw new HttpError(409,"ACTIVITY_ALREADY_EXECUTED","Aktiviteten er allerede knyttet til en gjennomføring.");
    // Upgrade only a consistent existing source association; never silently replace its plan.
    if(link?.template_id&&(link.template_id!==templateId||link.version_id!==versionId))throw new HttpError(409,"ACTIVITY_VERSION_CONFLICT","Aktiviteten er knyttet til en annen øktversjon. Fjern koblingen først.");
  }
  await tx`update public.activity_workout_links set template_id=null,version_id=null,version_origin=null,execution_id=null where user_id=${userId} and execution_id=${executionId} ${activityId?tx`and activity_id<>${activityId}`:tx``}`;
  if(activityId)await tx`insert into public.activity_workout_links(user_id,activity_id,template_id,version_id,version_origin,execution_id) values(${userId},${activityId},${templateId},${versionId},'execution',${executionId}) on conflict(user_id,activity_id) do update set template_id=excluded.template_id,version_id=excluded.version_id,version_origin=excluded.version_origin,execution_id=excluded.execution_id`;
}
export async function createWorkoutExecution(userId:string,templateId:string,raw:WorkoutExecutionInput):Promise<WorkoutExecution>{
  return withUser(userId,tx=>createWorkoutExecutionTx(tx,userId,templateId,raw));
}
export async function createWorkoutExecutionTx(tx:Transaction,userId:string,templateId:string,raw:WorkoutExecutionInput):Promise<WorkoutExecution>{
  const input=workoutExecutionInputSchema.parse(raw),operation=`workout-execution:create:${templateId}`;
  await lockOwner(tx,userId);
  const replay=await receipt(tx,userId,input.requestId,operation,input);
  if(replay)return getWorkoutExecutionTx(tx,userId,replay.executionId);
  const version=await versionTx(tx,userId,templateId,input.versionId,true);
  validateActual(input,version);
  const [row]=await tx`insert into public.workout_executions(user_id,template_id,version_id,observed_at,time_zone,local_date,notes,exercises)
    values(${userId},${templateId},${input.versionId},${input.observedAt},${input.timeZone},(${input.observedAt}::timestamptz at time zone ${input.timeZone})::date,${input.notes},${tx.json(input.exercises)}) returning id`;
  await associateTx(tx,userId,row.id,templateId,input.versionId,input.activityId);
  await saveReceipt(tx,userId,input.requestId,operation,input,row.id);
  return getWorkoutExecutionTx(tx,userId,row.id);
}
export async function getWorkoutExecution(userId:string,id:string):Promise<WorkoutExecution>{
  return withUser(userId,tx=>getWorkoutExecutionTx(tx,userId,id));
}
export async function getWorkoutExecutionTx(tx:Transaction,userId:string,id:string):Promise<WorkoutExecution>{
  return present(await rowTx(tx,userId,id));
}
export async function listWorkoutExecutions(userId:string,templateId:string,options:{limit?:number;cursor?:string;versionId?:string}={}):Promise<{executions:WorkoutExecution[];nextCursor:string|null}>{
  const limit=z.number().int().min(1).max(50).parse(options.limit??20);let cursor:{observedAt:string;id:string}|null=null;
  if(options.cursor)try{cursor=z.object({observedAt:z.iso.datetime(),id:z.string().uuid()}).strict().parse(JSON.parse(Buffer.from(options.cursor,"base64url").toString("utf8")));}catch{throw new HttpError(400,"INVALID_CURSOR","Hent listen på nytt.");}
  const versionId=options.versionId===undefined?undefined:z.string().uuid().parse(options.versionId);
  return withUser(userId,async tx=>{
    const [template]=await tx`select id from public.workout_templates where user_id=${userId} and id=${templateId}`;
    if(!template)throw new HttpError(404,"NOT_FOUND","Treningsøkten finnes ikke.");
    if(versionId)await versionTx(tx,userId,templateId,versionId,false);
    const rows=await tx`select e.*,e.local_date::text as local_date,v.version as version_number,v.name as template_name,l.activity_id from public.workout_executions e join public.workout_versions v on v.user_id=e.user_id and v.template_id=e.template_id and v.id=e.version_id left join public.activity_workout_links l on l.user_id=e.user_id and l.execution_id=e.id where e.user_id=${userId} and e.template_id=${templateId} and e.deleted_at is null ${versionId?tx`and e.version_id=${versionId}`:tx``} ${cursor?tx`and (e.observed_at,e.id)<(${cursor.observedAt}::timestamptz,${cursor.id}::uuid)`:tx``} order by e.observed_at desc,e.id desc limit ${limit+1}`;
    const visible=rows.slice(0,limit),last=visible.at(-1);
    return {executions:visible.map(present),nextCursor:rows.length>limit&&last?Buffer.from(JSON.stringify({observedAt:iso(last.observed_at),id:last.id})).toString("base64url"):null};
  });
}
export async function updateWorkoutExecution(userId:string,id:string,raw:WorkoutExecutionUpdateInput):Promise<WorkoutExecution>{
  return withUser(userId,tx=>updateWorkoutExecutionTx(tx,userId,id,raw));
}
export async function updateWorkoutExecutionTx(tx:Transaction,userId:string,id:string,raw:WorkoutExecutionUpdateInput):Promise<WorkoutExecution>{
  const input=workoutExecutionUpdateSchema.parse(raw),operation=`workout-execution:update:${id}`;
  await lockOwner(tx,userId);
  const replay=await receipt(tx,userId,input.requestId,operation,input),row=await rowTx(tx,userId,id);
  if(replay)return present(row);
  if(Number(row.revision)!==input.expectedRevision)throw conflict();
  if(input.versionId&&input.versionId!==row.version_id)throw new HttpError(400,"IMMUTABLE_VERSION","Gjennomføringen beholder den valgte øktversjonen.");
  const associationChanged=(row.activity_id??null)!==input.activityId;
  const version=await versionTx(tx,userId,String(row.template_id),String(row.version_id),associationChanged&&input.activityId!==null);
  validateActual(input,version);
  await associateTx(tx,userId,id,String(row.template_id),String(row.version_id),input.activityId);
  await tx`update public.workout_executions set observed_at=${input.observedAt},time_zone=${input.timeZone},notes=${input.notes},exercises=${tx.json(input.exercises)},association_revision=association_revision+${associationChanged?1:0} where user_id=${userId} and id=${id}`;
  await saveReceipt(tx,userId,input.requestId,operation,input,id);
  return getWorkoutExecutionTx(tx,userId,id);
}
export async function deleteWorkoutExecution(userId:string,id:string,raw:WorkoutExecutionDeleteInput):Promise<{id:string;deleted:true;revision:number}>{
  const input=workoutExecutionDeleteSchema.parse(raw),operation=`workout-execution:delete:${id}`;
  return withUser(userId,async tx=>{
    await lockOwner(tx,userId);
    const replay=await receipt(tx,userId,input.requestId,operation,input),row=await rowTx(tx,userId,id,true);
    if(replay)return {id,deleted:true,revision:Number(row.revision)};
    if(row.deleted_at)throw new HttpError(404,"NOT_FOUND","Gjennomføringen finnes ikke.");
    if(Number(row.revision)!==input.expectedRevision)throw conflict();
    await tx`update public.activity_workout_links set template_id=null,version_id=null,version_origin=null,execution_id=null where user_id=${userId} and execution_id=${id}`;
    const [deleted]=await tx`update public.workout_executions set deleted_at=clock_timestamp() where user_id=${userId} and id=${id} returning revision`;
    await saveReceipt(tx,userId,input.requestId,operation,input,id);
    return {id,deleted:true,revision:Number(deleted.revision)};
  });
}

/** Garmin link changes must not replace the immutable plan selected for manual facts. */
export async function syncActivityWorkoutExecutionTx(tx:Transaction,userId:string,activityId:string,templateId:string|null,versionId:string|null):Promise<void>{const [row]=await tx`select execution_id,template_id,version_id from public.activity_workout_links where user_id=${userId} and activity_id=${activityId}`;if(!row?.execution_id)return;if(templateId===null){await tx`update public.workout_executions set association_revision=association_revision+1 where user_id=${userId} and id=${row.execution_id}`;return;}if(row.template_id!==templateId||row.version_id!==versionId)throw new HttpError(409,"EXECUTION_VERSION_CONFLICT","Aktiviteten har en gjennomføring med en annen øktversjon. Fjern koblingen først.");}

/** Called before Garmin activity deletion. All actual exercise values and their audit remain independent. */
export async function eraseGarminExecutionReferencesTx(tx:Transaction,userId:string):Promise<void>{
  // Receipt fingerprints may include a former activity ID even though their results
  // contain only an execution ID. Remove those source-dependent retry traces too.
  await tx`delete from private.request_receipts r where r.user_id=${userId} and r.operation like 'workout-execution:%' and r.result->>'executionId' in (
    select l.execution_id::text from public.activity_workout_links l join public.activities a on a.user_id=l.user_id and a.id=l.activity_id where l.user_id=${userId} and a.source_provider='garmin' and l.execution_id is not null
    union select history.before_record->>'execution_id' from public.source_revisions history join public.activity_workout_links l on l.user_id=history.user_id and l.id=history.record_id join public.activities a on a.user_id=l.user_id and a.id=l.activity_id where history.user_id=${userId} and history.record_table='activity_workout_links' and a.source_provider='garmin'
    union select history.after_record->>'execution_id' from public.source_revisions history join public.activity_workout_links l on l.user_id=history.user_id and l.id=history.record_id join public.activities a on a.user_id=l.user_id and a.id=l.activity_id where history.user_id=${userId} and history.record_table='activity_workout_links' and a.source_provider='garmin'
  )`;
  await tx`delete from public.source_revisions r where r.user_id=${userId} and r.record_table='activity_workout_links' and r.record_id in (select l.id from public.activity_workout_links l join public.activities a on a.user_id=l.user_id and a.id=l.activity_id where l.user_id=${userId} and a.source_provider='garmin')`;
  await tx`delete from private.request_receipts r where r.user_id=${userId} and r.operation like 'workout:link:%' and r.result->>'activityId' in (select id::text from public.activities where user_id=${userId} and source_provider='garmin')`;
}
