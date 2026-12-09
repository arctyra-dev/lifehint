import "server-only";
import type { Transaction } from "./db";
import { enqueueJobTx } from "./queue";
import { validDate } from "../integrations/types";

/** Caller already owns this user's profile lock; never opens a nested transaction. */
export async function invalidateAndScheduleInsightsTx(tx:Transaction,userId:string,changedDate:string|readonly string[]):Promise<string[]> {
  const changedDates = [...new Set(typeof changedDate === "string" ? [changedDate] : changedDate)].map(validDate);
  if (!changedDates.length) return [];
  const [profile]=await tx`select account_generation,time_zone from public.profiles where user_id=${userId} for update`;
  if(!profile)throw new Error("ACCOUNT_MISSING");
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:profile.time_zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  await tx`update public.insight_snapshots set superseded=true where user_id=${userId} and not superseded
    and exists (select 1 from unnest(${changedDates}::date[]) as changed(day) where date between changed.day and changed.day+42)`;
  // Each changed date affects its own 42-day window. Batch overlaps before scheduling.
  const dates=await tx`select distinct affected.date from (
    select unnest(${changedDates}::date[]) as date
    union select date from public.insight_snapshots where user_id=${userId}
    union select date from public.daily_metrics where user_id=${userId}
    union select date from public.daily_entries where user_id=${userId}
  ) affected where affected.date<=${today}::date
    and exists (select 1 from unnest(${changedDates}::date[]) as changed(day) where affected.date between changed.day and changed.day+42)
    order by affected.date`;
  const scheduled:string[]=[];
  for(const row of dates){
    const date=row.date instanceof Date?row.date.toISOString().slice(0,10):String(row.date).slice(0,10);
    const [pending]=await tx`select id from private.jobs where user_id=${userId} and account_generation=${profile.account_generation} and kind='insights' and payload->>'date'=${date} and (status='queued' or (status='running' and payload->>'insightChecked' is distinct from 'true')) limit 1`;
    if(pending)continue;
    // No permanent half-day/request ID: a later mutation after completion needs a fresh job.
    await enqueueJobTx(tx,userId,"insights",{date});scheduled.push(date);
  }
  return scheduled;
}
