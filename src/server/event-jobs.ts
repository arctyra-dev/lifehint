import 'server-only';
import { createHash } from 'node:crypto';
import type { HealthEvent } from '@/contracts';
import { healthEventInputSchema,healthEventPatchSchema,type HealthEventInput,type HealthEventPatch } from '@/domain/health-events';
import { getDb,type Transaction } from './db';
import { invalidateAndScheduleInsightsTx } from './insight-refresh';
import { eventView } from './repository';
import { assertLocalDate,HttpError } from './validation';

export type { HealthEventInput,HealthEventPatch } from '@/domain/health-events';
type EventData=ReturnType<typeof healthEventInputSchema.parse>;
const offset=(date:string,days:number)=>{const value=new Date(`${date}T00:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
const dateString=(date:unknown)=>date instanceof Date?date.toISOString().slice(0,10):String(date).slice(0,10);
const payload=(input:EventData)=>({type:input.type,title:input.title,startDate:input.startDate,endDate:input.endDate??null,notes:input.notes,symptoms:input.symptoms,factors:input.factors,actions:input.actions});
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
function parseCreate(input:HealthEventInput):EventData {
  const parsed=healthEventInputSchema.safeParse(input);
  if(!parsed.success)throw new HttpError(400,'INVALID_INPUT','Kontroller hendelsens datoer og opplysninger.');
  return parsed.data;
}

/** Caller holds the profile lock. Scan existing evidence dates, even for ancient
 * intervals; old snapshots stay persisted with superseded=true.
 */
export async function invalidateHealthEventIntervalTx(tx:Transaction,userId:string,startDate:string,endDate:string|null,today:string){
  const end=endDate&&endDate<today?endDate:today;
  const affectedThrough=offset(end,42)<today?offset(end,42):today;
  const existing=await tx`select distinct date from public.insight_snapshots where user_id=${userId} and date between ${startDate}::date and ${affectedThrough}::date order by date`;
  const candidates=[startDate,...existing.map(row=>dateString(row.date)),...(today<=offset(end,42)?[today]:[])].sort();
  let coveredThrough='';const anchors=new Set<string>();
  for(const candidate of candidates){
    if(candidate<=coveredThrough)continue;
    const anchor=candidate>end?end:candidate;
    await invalidateAndScheduleInsightsTx(tx,userId,anchor);anchors.add(anchor);coveredThrough=offset(anchor,42);
  }
  if(today<=offset(end,42)&&!anchors.has(today))await invalidateAndScheduleInsightsTx(tx,userId,today);
}
async function replay(tx:Transaction,userId:string,requestId:string|undefined,operation:'create'|'update',inputHash:string){
  if(!requestId)return null;
  const [saved]=await tx`select operation,input_hash,response from private.health_event_requests where user_id=${userId} and request_id=${requestId}`;
  if(!saved)return null;
  if(saved.operation!==operation||saved.input_hash!==inputHash)throw new HttpError(409,'REQUEST_CONFLICT','Forespørselen er allerede brukt til en annen endring.');
  return saved.response as HealthEvent;
}
async function receipt(tx:Transaction,userId:string,requestId:string|undefined,operation:'create'|'update',inputHash:string,event:HealthEvent){
  if(requestId)await tx`insert into private.health_event_requests(user_id,request_id,event_id,operation,input_hash,response) values(${userId},${requestId},${event.id},${operation},${inputHash},${tx.json(event as never)})`;
}
async function profileContext(tx:Transaction,userId:string){
  const [profile]=await tx`select time_zone from public.profiles where user_id=${userId} for update`;
  if(!profile)throw new HttpError(404,'ACCOUNT_MISSING','Kontoen finnes ikke.');
  return {timeZone:String(profile.time_zone),today:new Intl.DateTimeFormat('sv-SE',{timeZone:profile.time_zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())};
}
export async function createHealthEventWithInsights(userId:string,input:HealthEventInput):Promise<HealthEvent>{
  return await getDb().begin(tx=>createHealthEventWithInsightsTx(tx,userId,input)) as HealthEvent;
}
export async function createHealthEventWithInsightsTx(tx:Transaction,userId:string,input:HealthEventInput):Promise<HealthEvent>{
  const parsed=parseCreate(input),data=payload(parsed),inputHash=hash(data);
  const context=await profileContext(tx,userId);
  const previous=await replay(tx,userId,parsed.requestId,'create',inputHash);if(previous)return previous;
  assertLocalDate(parsed.startDate,context.timeZone);
  const [row]=await tx`insert into public.health_events(user_id,type,title,start_date,end_date,notes,symptoms,factors,actions) values(${userId},${data.type},${data.title},${data.startDate},${data.endDate},${data.notes},${tx.json(data.symptoms)},${tx.json(data.factors)},${tx.json(data.actions)}) returning *`;
  const event=eventView(row);
  await invalidateHealthEventIntervalTx(tx,userId,data.startDate,data.endDate,context.today);
  await receipt(tx,userId,parsed.requestId,'create',inputHash,event);
  return event;
}
export async function updateHealthEventWithInsights(userId:string,eventId:string,input:HealthEventPatch):Promise<HealthEvent>{
  return await getDb().begin(tx=>updateHealthEventWithInsightsTx(tx,userId,eventId,input)) as HealthEvent;
}
/** Shared atomic boundary for reviewed source mappings. The caller must commit
 * this transaction together with its source checks and reconciliation receipt.
 */
export async function updateHealthEventWithInsightsTx(tx:Transaction,userId:string,eventId:string,input:HealthEventPatch):Promise<HealthEvent>{
  const validated=healthEventPatchSchema.safeParse(input);
  if(!validated.success)throw new HttpError(400,'INVALID_INPUT','Kontroller hendelsens datoer og opplysninger.');
  const parsed=validated.data,data=payload(parsed),inputHash=hash({eventId,expectedRevision:parsed.expectedRevision,...data});
    const context=await profileContext(tx,userId);
    const previous=await replay(tx,userId,parsed.requestId,'update',inputHash);if(previous)return previous;
    const [row]=await tx`select * from public.health_events where user_id=${userId} and id=${eventId} for update`;
    if(!row)throw new HttpError(404,'EVENT_NOT_FOUND','Hendelsen finnes ikke.');
    if(Number(row.revision)!==parsed.expectedRevision)throw new HttpError(409,'REVISION_CONFLICT','Hendelsen er endret. Hent nyeste versjon og gjennomgå endringene.');
    assertLocalDate(parsed.startDate,context.timeZone);
    const current=eventView(row);
    if(hash(payload({...current,symptoms:current.symptoms??[],factors:current.factors??[],actions:current.actions??[]}))===hash(data)){
      await receipt(tx,userId,parsed.requestId,'update',inputHash,current);return current;
    }
    const baseline=row.source_baseline??(current.source.provider==='prototype'||current.source.provider==='sheet'?payload({...current,symptoms:current.symptoms??[],factors:current.factors??[],actions:current.actions??[]}):null);
    const [saved]=await tx`update public.health_events set type=${data.type},title=${data.title},start_date=${data.startDate},end_date=${data.endDate},notes=${data.notes},symptoms=${tx.json(data.symptoms)},factors=${tx.json(data.factors)},actions=${tx.json(data.actions)},manual_override=true,source_baseline=${baseline?tx.json(baseline as never):null} where user_id=${userId} and id=${eventId} and revision=${parsed.expectedRevision} returning *`;
    if(!saved)throw new HttpError(409,'REVISION_CONFLICT','Hendelsen er endret. Hent nyeste versjon og gjennomgå endringene.');
    await invalidateHealthEventIntervalTx(tx,userId,current.startDate,current.endDate,context.today);
    await invalidateHealthEventIntervalTx(tx,userId,data.startDate,data.endDate,context.today);
    const event=eventView(saved);await receipt(tx,userId,parsed.requestId,'update',inputHash,event);return event;
}
