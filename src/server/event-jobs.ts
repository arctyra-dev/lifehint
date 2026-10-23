import "server-only";
import type { HealthEvent,SymptomLog } from '@/contracts';
import { getDb } from './db';
import { invalidateAndScheduleInsightsTx } from './insight-refresh';
import { eventView } from './repository';
import { assertLocalDate,HttpError } from './validation';

export interface HealthEventInput {type:'illness'|'injury'|'other';title:string;startDate:string;endDate?:string|null;notes:string;symptoms:SymptomLog[]}
const offset=(date:string,days:number)=>{const value=new Date(`${date}T00:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
const dateString=(date:unknown)=>date instanceof Date?date.toISOString().slice(0,10):String(date).slice(0,10);

/** Event intervals affect every persisted analysis whose prior 42-day window
 * overlaps them. Iterate existing evidence dates, never every elapsed day.
 */
export async function createHealthEventWithInsights(userId:string,input:HealthEventInput):Promise<HealthEvent>{
  return await getDb().begin(async tx=>{
    const [profile]=await tx`select time_zone from public.profiles where user_id=${userId} for update`;
    if(!profile)throw new HttpError(404,'ACCOUNT_MISSING','Kontoen finnes ikke.');
    assertLocalDate(input.startDate,profile.time_zone);
    if(input.endDate){
      const end=new Date(`${input.endDate}T12:00:00Z`);
      if(!Number.isFinite(end.getTime())||end.toISOString().slice(0,10)!==input.endDate||input.endDate<input.startDate)throw new HttpError(400,'INVALID_RANGE','Sluttdato må følge startdato og være en gyldig dato.');
    }
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:profile.time_zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const end=input.endDate&&input.endDate<today?input.endDate:today;
    const affectedThrough=offset(end,42)<today?offset(end,42):today;
    const [event]=await tx`insert into public.health_events(user_id,type,title,start_date,end_date,notes,symptoms) values(${userId},${input.type},${input.title},${input.startDate},${input.endDate??null},${input.notes},${tx.json(input.symptoms)}) returning *`;
    const existing=await tx`select distinct date from public.insight_snapshots where user_id=${userId} and date between ${input.startDate}::date and ${affectedThrough}::date order by date`;
    const candidates=[input.startDate,...existing.map(row=>dateString(row.date)),...(today<=offset(end,42)?[today]:[])].sort();
    let coveredThrough='';
    const anchors=new Set<string>();
    for(const candidate of candidates){
      if(candidate<=coveredThrough)continue;
      // Anchoring the final tail at the event's last active day avoids
      // invalidating unrelated snapshots beyond endDate + 42 days.
      const anchor=candidate>end?end:candidate;
      await invalidateAndScheduleInsightsTx(tx,userId,anchor);
      anchors.add(anchor);
      coveredThrough=offset(anchor,42);
    }
    // Today may have no metric/entry/snapshot yet, so an earlier range scan
    // cannot discover it. Its explicit anchor guarantees an immediate readout.
    if(today<=offset(end,42)&&!anchors.has(today))await invalidateAndScheduleInsightsTx(tx,userId,today);
    return eventView(event);
  }) as HealthEvent;
}
