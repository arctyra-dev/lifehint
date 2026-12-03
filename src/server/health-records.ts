import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ClinicalRecord } from "../contracts";
import { healthRecordInputSchema,healthPreferenceMetadataPatchSchema,mergeHealthRecordData,mergeHealthMetadata,type HealthRecordInput,type HealthPreferenceMetadataPatch } from "../domain/health-records";
import { withUser,type Transaction } from "./db";
import { HttpError } from "./validation";
import {lockLabOwner,labRequestReceipt,saveLabReceipt} from './lab-groups';

type Row=Record<string,unknown>;
export function clinicalRecordView(row:Row):ClinicalRecord{
  const data=(row.data??{}) as ClinicalRecord;
  const subtype=row.subtype as ClinicalRecord["subtype"];
  return {...data,reviewedMapping:undefined,id:String(row.id),kind:String(row.kind),subtype:subtype??null,revision:Number(row.revision??1),labGroupId:row.lab_group_id?String(row.lab_group_id):null,needsReview:Boolean(row.needs_review)||row.kind==="archive"||((row.kind==="regimen"||row.kind==="preference")&&!subtype),source:{...data.source,provider:(data.source?.provider??row.source_provider) as ClinicalRecord["source"]["provider"],externalId:String(row.external_id),knownAt:new Date(row.known_at as string|Date).toISOString()}};
}
const json=(tx:Transaction,data:unknown)=>tx.json(JSON.parse(JSON.stringify(data)));
async function editableRecord(tx:Transaction,userId:string,id:string,expectedRevision:number|undefined){
  const [previous]=await tx`select * from public.clinical_records where user_id=${userId} and id=${id} for update`;
  if(!previous)throw new HttpError(404,"NOT_FOUND","Opplysningen finnes ikke.");
  if(previous.revision!==expectedRevision)throw new HttpError(409,"REVISION_CONFLICT","Opplysningen er endret. Hent nyeste versjon før du lagrer.");
  return previous;
}
export const healthPlacementSchema=z.object({kind:z.enum(["condition","regimen","lab","goal","preference","archive"]),subtype:z.enum(["medication","supplement","food","training"]).nullable().optional(),needsReview:z.boolean()}).strict().superRefine((input,context)=>{
  if(input.subtype&&!(input.kind==="regimen"&&["medication","supplement"].includes(input.subtype))&&!(input.kind==="preference"&&["food","training"].includes(input.subtype)))context.addIssue({code:"custom",message:"Underkategori passer ikke typen."});
  if((input.kind==="archive"||((input.kind==="regimen"||input.kind==="preference")&&!input.subtype))&&!input.needsReview)context.addIssue({code:"custom",message:"Uavklart innhold krever gjennomgang."});
});
/** The reconciliation CLI uses the same lock/revision boundary as manual edits.
 * Only placement metadata changes; source JSON is retained byte-for-byte. */
export async function reclassifyHealthRecordTx(tx:Transaction,userId:string,id:string,expectedRevision:number,proposal:z.infer<typeof healthPlacementSchema>){
  proposal=healthPlacementSchema.parse(proposal);const previous=await editableRecord(tx,userId,id,expectedRevision);
  const [saved]=await tx`update public.clinical_records set kind=${proposal.kind},subtype=${proposal.subtype??null},lab_group_id=${proposal.kind==='lab'?previous.lab_group_id:null},needs_review=${Boolean(previous.import_conflict)||proposal.needsReview},manual_override=true where user_id=${userId} and id=${id} and revision=${expectedRevision} returning *`;
  return clinicalRecordView(saved);
}
export async function saveHealthRecordTx(tx:Transaction,userId:string,input:HealthRecordInput,id?:string,expectedRevision?:number):Promise<ClinicalRecord>{
  input=healthRecordInputSchema.parse(input);
  if(input.kind==='lab'&&input.labGroupId){const [group]=await tx`select id from public.lab_result_groups where user_id=${userId} and id=${input.labGroupId} for share`;if(!group)throw new HttpError(404,'NOT_FOUND','Gruppen finnes ikke. Hent nyeste liste.');}
  if(id){
    const previous=await editableRecord(tx,userId,id,expectedRevision);
    const data=mergeHealthRecordData(previous.data,input);
    const pending=previous.import_conflict&&!input.reviewedImportConflict?previous.import_conflict:null;
    const groupId=input.kind==='lab'?(input.labGroupId===undefined?previous.lab_group_id:input.labGroupId):null;
    const [saved]=await tx`update public.clinical_records set kind=${input.kind},subtype=${"subtype" in input?input.subtype:null},lab_group_id=${groupId},needs_review=${Boolean(pending)||(input.needsReview??false)},manual_override=true,import_conflict=${pending?json(tx,pending):null},data=${json(tx,data)} where user_id=${userId} and id=${id} and revision=${expectedRevision!} returning *`;
    return clinicalRecordView(saved);
  }
  const externalId=randomUUID();
  const data=mergeHealthRecordData({source:{provider:"manual",externalId},date:null},input);
  const [saved]=await tx`insert into public.clinical_records(user_id,kind,subtype,needs_review,manual_override,data,source_provider,external_id,lab_group_id) values(${userId},${input.kind},${"subtype" in input?input.subtype:null},${input.needsReview??false},true,${json(tx,data)},'manual',${externalId},${input.kind==='lab'?input.labGroupId??null:null}) returning *`;
  return clinicalRecordView(saved);
}
export async function saveHealthRecord(userId:string,input:HealthRecordInput,id?:string,expectedRevision?:number,requestId?:string){
  input=healthRecordInputSchema.parse(input);if(requestId)z.string().uuid().parse(requestId);
  return withUser(userId,async tx=>{
    await lockLabOwner(tx,userId);
    const operation=`health-record:${id??'create'}`,payload={input,id:id??null,expectedRevision:expectedRevision??null};
    const replay=requestId?await labRequestReceipt(tx,userId,requestId,operation,payload):undefined;
    if(replay){const [current]=await tx`select * from public.clinical_records where user_id=${userId} and id=${replay.id!}`;if(!current)throw new HttpError(404,'NOT_FOUND','Opplysningen finnes ikke.');return clinicalRecordView(current);}
    const saved=await saveHealthRecordTx(tx,userId,input,id,expectedRevision);
    if(requestId)await saveLabReceipt(tx,userId,requestId,operation,payload,saved.id);return saved;
  });
}
/** A badge click confirms only the supplied metadata, never the rest of a clinical record. */
export async function saveHealthPreferenceMetadata(userId:string,id:string,input:HealthPreferenceMetadataPatch){
  input=healthPreferenceMetadataPatchSchema.parse(input);
  return withUser(userId,async tx=>{
    const previous=await editableRecord(tx,userId,id,input.expectedRevision);
    if(previous.kind!=="preference")throw new HttpError(400,"NOT_PREFERENCE","Disse valgene gjelder bare preferanser.");
    const data=mergeHealthMetadata(previous.data,{preferenceStance:input.preferenceStance,preferencePriority:input.preferencePriority});
    const [saved]=await tx`update public.clinical_records set data=${json(tx,data)},manual_override=true where user_id=${userId} and id=${id} and revision=${input.expectedRevision} returning *`;
    return clinicalRecordView(saved);
  });
}
export async function getHealthRecord(userId:string,id:string){return withUser(userId,async tx=>{
  const [row]=await tx`select * from public.clinical_records where user_id=${userId} and id=${id}`;
  if(!row)throw new HttpError(404,"NOT_FOUND","Opplysningen finnes ikke.");
  const changes=await tx`select before_record,after_record,before_known_at,known_at from public.source_revisions where user_id=${userId} and record_table='clinical_records' and record_id=${id} order by known_at,id`;
  const history:Array<{revision:number;knownAt:string;record:ClinicalRecord}>=[];
  if(changes.length){const first=changes[0];const record=clinicalRecordView({...first.before_record,known_at:first.before_known_at});history.push({revision:record.revision!,knownAt:record.source.knownAt!,record});}
  for(const change of changes){const record=clinicalRecordView({...change.after_record,known_at:change.known_at});history.push({revision:record.revision!,knownAt:record.source.knownAt!,record});}
  const pending=row.import_conflict as {kind?:unknown;data?:unknown}|null;
  const pendingImport=pending&&typeof pending.kind==="string"&&pending.data&&typeof pending.data==="object"?{record:clinicalRecordView({...row,kind:pending.kind,data:pending.data,subtype:null})}:null;
  return {record:clinicalRecordView(row),history,pendingImport};
});}
