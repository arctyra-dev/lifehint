import 'server-only';
import {createHash} from 'node:crypto';
import {labGroupCreateSchema,labGroupRenameSchema,labGroupOrderSchema,type LabResultGroup,type LabGroupCreateInput,type LabGroupRenameInput,type LabGroupOrderInput} from '../domain/lab-groups';
import {withUser,type Transaction} from './db';
import {HttpError} from './validation';
const fingerprint=(input:unknown)=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
const conflict=()=>new HttpError(409,'REVISION_CONFLICT','Gruppene er endret. Hent nyeste versjon før du lagrer.');
export async function lockLabOwner(tx:Transaction,userId:string){
 const [owner]=await tx`select user_id from public.profiles where user_id=${userId} for update`;
 if(!owner)throw new HttpError(404,'NOT_FOUND','Kontoen finnes ikke.');
}
export async function labRequestReceipt(tx:Transaction,userId:string,requestId:string,operation:string,input:unknown){
 const [row]=await tx`select operation,result from private.request_receipts where user_id=${userId} and request_id=${requestId}`;
 if(row&&(row.operation!==operation||row.result.fingerprint!==fingerprint(input)))throw new HttpError(409,'REQUEST_CONFLICT','Forespørselen er allerede brukt til en annen endring.');
 return row?.result as {id?:string}|undefined;
}
export async function saveLabReceipt(tx:Transaction,userId:string,requestId:string,operation:string,input:unknown,id?:string){
 await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${requestId},${operation},${tx.json({fingerprint:fingerprint(input),...(id?{id}:{})})})`;
}
const view=(row:Record<string,unknown>):LabResultGroup=>({id:String(row.id),name:String(row.name),position:Number(row.position),revision:Number(row.revision),createdAt:new Date(row.created_at as string).toISOString(),knownAt:new Date(row.known_at as string).toISOString()});
export async function listLabGroupsTx(tx:Transaction,userId:string):Promise<LabResultGroup[]>{return (await tx`select * from public.lab_result_groups where user_id=${userId} order by position,created_at,id`).map(view);}
export function listLabGroups(userId:string){return withUser(userId,tx=>listLabGroupsTx(tx,userId));}
async function groupRow(tx:Transaction,userId:string,id:string){
 const [row]=await tx`select * from public.lab_result_groups where user_id=${userId} and id=${id}`;
 if(!row)throw new HttpError(404,'NOT_FOUND','Gruppen finnes ikke.');return row;
}
export async function createLabGroupTx(tx:Transaction,userId:string,raw:LabGroupCreateInput){const input=labGroupCreateSchema.parse(raw);
 await lockLabOwner(tx,userId);const replay=await labRequestReceipt(tx,userId,input.requestId,'lab-group:create',input);
 if(replay)return view(await groupRow(tx,userId,replay.id!));
 const [row]=await tx`insert into public.lab_result_groups(user_id,name,position) select ${userId},${input.name},coalesce(max(position)+1,0) from public.lab_result_groups where user_id=${userId} returning *`;
 await saveLabReceipt(tx,userId,input.requestId,'lab-group:create',input,row.id);return view(row);
}
export async function renameLabGroupTx(tx:Transaction,userId:string,id:string,raw:LabGroupRenameInput){const input=labGroupRenameSchema.parse(raw),operation=`lab-group:rename:${id}`;
 await lockLabOwner(tx,userId);const replay=await labRequestReceipt(tx,userId,input.requestId,operation,input),row=await groupRow(tx,userId,id);
 if(replay)return view(row);if(row.revision!==input.expectedRevision)throw conflict();
 const [saved]=await tx`update public.lab_result_groups set name=${input.name} where user_id=${userId} and id=${id} returning *`;
 await saveLabReceipt(tx,userId,input.requestId,operation,input,id);return view(saved);
}
export async function setLabGroupOrderTx(tx:Transaction,userId:string,raw:LabGroupOrderInput){const input=labGroupOrderSchema.parse(raw),operation='lab-group:order';
 await lockLabOwner(tx,userId);const replay=await labRequestReceipt(tx,userId,input.requestId,operation,input),current=await listLabGroupsTx(tx,userId);
 if(replay)return current;
 if(input.expectedOrder.length!==current.length||input.expectedOrder.some((id,index)=>id!==current[index].id))throw conflict();
 const owned=new Set(current.map(row=>row.id));
 if(input.groupIds.length!==owned.size||input.groupIds.some(id=>!owned.has(id)))throw new HttpError(400,'INVALID_GROUP_ORDER','Rekkefølgen må inneholde hver gruppe én gang.');
 for(const [position,id] of input.groupIds.entries())await tx`update public.lab_result_groups set position=${position} where user_id=${userId} and id=${id} and position<>${position}`;
 await saveLabReceipt(tx,userId,input.requestId,operation,input);return listLabGroupsTx(tx,userId);
}

export function createLabGroup(userId:string,raw:LabGroupCreateInput){return withUser(userId,tx=>createLabGroupTx(tx,userId,raw));}
export function renameLabGroup(userId:string,id:string,raw:LabGroupRenameInput){return withUser(userId,tx=>renameLabGroupTx(tx,userId,id,raw));}
export function setLabGroupOrder(userId:string,raw:LabGroupOrderInput){return withUser(userId,tx=>setLabGroupOrderTx(tx,userId,raw));}
