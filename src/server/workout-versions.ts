import "server-only";
import {createHash} from "node:crypto";
import {z} from "zod";
import {withUser,type Transaction} from "./db";
import {HttpError} from "./validation";
import {getWorkoutTemplate} from "./workouts";
import {workoutVersionCreateSchema,type WorkoutVersionCreateInput,type WorkoutVersion,type WorkoutProgramVersion} from "../domain/workout-versioning";
import type {WorkoutTemplate} from "../domain/workouts";
type Row=Record<string,unknown>;
const iso=(value:unknown)=>new Date(value as string).toISOString();
export function workoutVersion(r:Row):WorkoutVersion{return {id:String(r.id),templateId:String(r.template_id),version:Number(r.version),name:String(r.name),exercises:r.exercises as WorkoutVersion["exercises"],...(r.format==null?{}:{format:r.format as WorkoutVersion["format"]}),...(r.exercise_order==null?{}:{exerciseOrder:r.exercise_order as number[]}),createdAt:iso(r.created_at),knownAt:iso(r.known_at),origin:String(r.origin)};}
function pageOptions(options:{limit?:number;cursor?:string}){
 const limit=z.number().int().min(1).max(50).parse(options.limit??20);let cursor:number|undefined;
 if(options.cursor){try{cursor=z.number().int().positive().parse(JSON.parse(Buffer.from(options.cursor,"base64url").toString("utf8")));}catch{throw new HttpError(400,"INVALID_CURSOR","Hent listen på nytt.");}}
 return {limit,cursor};
}
export async function listWorkoutVersions(userId:string,id:string,options:{limit?:number;cursor?:string}={}):Promise<{versions:WorkoutVersion[];nextCursor:string|null}>{
 const {limit,cursor}=pageOptions(options);
 return withUser(userId,async tx=>{
  const [template]=await tx`select id from public.workout_templates where user_id=${userId} and id=${id}`;if(!template)throw new HttpError(404,"NOT_FOUND","Treningsøkten finnes ikke.");
  const rows=await tx`select * from public.workout_versions where user_id=${userId} and template_id=${id} ${cursor?tx`and version<${cursor}`:tx``} order by version desc limit ${limit+1}`;
  const visible=rows.slice(0,limit);return {versions:visible.map(workoutVersion),nextCursor:rows.length>limit?Buffer.from(JSON.stringify(visible.at(-1)!.version)).toString("base64url"):null};
 });
}
// Caller owns the profile lock and optimistic revision validation.
export async function appendWorkoutVersionTx(tx:Transaction,userId:string,id:string,content:{name:string;exercises:WorkoutTemplate["exercises"];format?:WorkoutTemplate["format"];exerciseOrder?:number[]},origin:string){
 const [current]=await tx`select v.* from public.workout_templates t join public.workout_versions v on v.user_id=t.user_id and v.id=t.current_version_id where t.user_id=${userId} and t.id=${id}`;
 if(!current)throw new HttpError(404,"NOT_FOUND","Treningsøkten finnes ikke.");
 // JSONB equality ignores object key ordering; omission and explicit standard
 // format are semantically the same. Identity order is stored as unknown/null.
 const order=content.exerciseOrder?.every((index,position)=>index===position)?null:content.exerciseOrder??null;
 const format=content.format?.type==="standard"?null:content.format??null;
 const currentFormat=current.format?.type==="standard"?null:current.format;
 const currentOrder=current.exercise_order?.every((index:number,position:number)=>index===position)?null:current.exercise_order;
 const [same]=await tx`select ${current.name}::text=${content.name}::text and ${tx.json(current.exercises)}::jsonb=${tx.json(content.exercises)}::jsonb and (${currentFormat?tx.json(currentFormat):null}::jsonb is not distinct from ${format?tx.json(format):null}::jsonb) and (${currentOrder}::integer[] is not distinct from ${order}::integer[]) as unchanged`;
 if(same.unchanged)return;
 const [version]=await tx`insert into public.workout_versions(user_id,template_id,version,name,exercises,format,exercise_order,origin) values(${userId},${id},${Number(current.version)+1},${content.name},${tx.json(content.exercises)},${format?tx.json(format):null},${order}::integer[],${origin}) returning id`;
 await tx`update public.workout_templates set current_version_id=${version.id} where user_id=${userId} and id=${id}`;
}
export async function createWorkoutVersion(userId:string,id:string,raw:WorkoutVersionCreateInput):Promise<WorkoutTemplate>{
 await withUser(userId,tx=>createWorkoutVersionTx(tx,userId,id,raw));
 return (await getWorkoutTemplate(userId,id)).template;
}
export async function createWorkoutVersionTx(tx:Transaction,userId:string,id:string,raw:WorkoutVersionCreateInput):Promise<{versionId:string;revision:number}>{
 const input=workoutVersionCreateSchema.parse(raw),operation=`workout:version:${id}`,fingerprint=createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const [owner]=await tx`select user_id from public.profiles where user_id=${userId} for update`;if(!owner)throw new HttpError(404,"NOT_FOUND","Kontoen finnes ikke.");
  const [row]=await tx`select t.*,p.archived_at as program_archived_at from public.workout_templates t left join public.workout_programs p on p.user_id=t.user_id and p.id=t.program_id where t.user_id=${userId} and t.id=${id}`;
  if(!row)throw new HttpError(404,"NOT_FOUND","Treningsøkten finnes ikke.");
  const [replay]=await tx`select operation,result from private.request_receipts where user_id=${userId} and request_id=${input.requestId}`;
  if(replay){
   if(replay.operation!==operation||replay.result.fingerprint!==fingerprint)throw new HttpError(409,"REQUEST_CONFLICT","Forespørselen er allerede brukt.");
   return {versionId:String(replay.result.versionId??row.current_version_id),revision:Number(replay.result.revision??row.revision)};
  }
  if(Number(row.revision)!==input.expectedRevision)throw new HttpError(409,"REVISION_CONFLICT","Valget er endret. Hent nyeste versjon før du lagrer.");
  if(row.archived_at||row.program_archived_at)throw new HttpError(400,"TEMPLATE_ARCHIVED","Åpne økten og treningsoppsettet før du lager en ny versjon.");
  const exercises=[];
  for(const exercise of input.exercises){
   if(exercise.exerciseId){const [found]=await tx`select id from public.exercises where id=${exercise.exerciseId}`;if(!found)throw new HttpError(404,"EXERCISE_NOT_FOUND","Øvelsen finnes ikke.");}
   exercises.push(exercise);
  }
  // New content is submitted in display order. An unchanged editor must retain
  // the current raw index layout and separate order rather than reset it.
  const [current]=await tx`select name,exercises,format,exercise_order from public.workout_versions where user_id=${userId} and id=${row.current_version_id}`;
  const visible=current.exercise_order?(current.exercise_order as number[]).map(index=>current.exercises[index]):current.exercises;
  const [same]=await tx`select ${tx.json(exercises)}::jsonb=${tx.json(visible)}::jsonb as exercises_unchanged`;
  await appendWorkoutVersionTx(tx,userId,id,{name:input.name,exercises:same.exercises_unchanged?current.exercises:exercises,format:input.format,...(same.exercises_unchanged&&current.exercise_order?{exerciseOrder:current.exercise_order}:{})},"edited");
  const [saved]=await tx`select current_version_id,revision from public.workout_templates where user_id=${userId} and id=${id}`;
  const result={versionId:String(saved.current_version_id),revision:Number(saved.revision)};
  await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${input.requestId},${operation},${tx.json({templateId:id,fingerprint,...result})})`;
  return result;
}
export async function listWorkoutProgramVersions(userId:string,id:string,options:{limit?:number;cursor?:string}={}):Promise<{versions:WorkoutProgramVersion[];nextCursor:string|null}>{
 const {limit,cursor}=pageOptions(options);
 return withUser(userId,async tx=>{
  const [program]=await tx`select id from public.workout_programs where user_id=${userId} and id=${id}`;if(!program)throw new HttpError(404,"NOT_FOUND","Treningsoppsettet finnes ikke.");
  const rows=await tx`select * from public.workout_program_versions where user_id=${userId} and program_id=${id} ${cursor?tx`and version<${cursor}`:tx``} order by version desc limit ${limit+1}`;
  const versions:WorkoutProgramVersion[]=[];
  for(const r of rows.slice(0,limit)){
   const members=await tx`select v.template_id,v.id,v.version,v.name from public.workout_program_version_members m join public.workout_versions v on v.user_id=m.user_id and v.template_id=m.template_id and v.id=m.version_id where m.user_id=${userId} and m.program_version_id=${r.id} order by v.name,v.template_id`;
   versions.push({id:r.id,programId:r.program_id,version:r.version,name:r.name,createdAt:iso(r.created_at),knownAt:iso(r.known_at),members:members.map(m=>({templateId:m.template_id,versionId:m.id,versionNumber:m.version,name:m.name}))});
  }
  return {versions,nextCursor:rows.length>limit?Buffer.from(JSON.stringify(versions.at(-1)!.version)).toString("base64url"):null};
 });
}
