import type { Metric, SourceRef } from "../contracts";
import type { NormalizedSyncResult } from "../integrations/types";
import type { Transaction } from "../server/db";
import { invalidateAndScheduleInsightsTx } from "../server/insight-refresh";

const stableSource=(source:SourceRef)=>({provider:source.provider,...(source.externalId?{externalId:source.externalId}:{}),...(source.label?{label:source.label}:{})});
const iso=(value:unknown)=>new Date(value as string).toISOString();
const dateText=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
export function metricFromRow(row:Record<string,unknown>):Metric {
  return {...row.data as object,code:String(row.code),label:String(row.label||row.code),value:row.value===null?null:Number(row.value),unit:String(row.unit),date:row.date instanceof Date?row.date.toISOString().slice(0,10):String(row.date).slice(0,10),source:{...row.source as SourceRef,importedAt:iso(row.imported_at),knownAt:iso(row.known_at)}};
}
/** Caller owns the generation/lease transaction. Stable JSON excludes fetch-clock timestamps. */
export async function persistGarminTx(tx:Transaction,userId:string,result:NormalizedSyncResult,timeZone:string) {
  const rawIds=new Map<string,string>();
  for(const raw of result.rawRecords){
    const data={kind:raw.kind,payload:raw.payload,...(raw.localDate?{localDate:raw.localDate}:{}),timeZone:raw.timeZone??timeZone};
    const [row]=await tx`insert into public.raw_records(user_id,source_provider,external_id,data,observed_at) values(${userId},'garmin',${raw.externalId},${tx.json(data as never)},${raw.observedAt??null}) on conflict(user_id,source_provider,external_id) do update set data=excluded.data,observed_at=excluded.observed_at,updated_at=now() returning id`;
    rawIds.set(raw.externalId,row.id);
  }
  const missingDependencyIds = [...new Set(result.metrics.flatMap(metric => metric.rawDependencies ?? []))]
    .filter(id => !rawIds.has(id));
  if (missingDependencyIds.length) {
    const rows = await tx`select id, external_id from public.raw_records where user_id=${userId}
      and source_provider='garmin' and external_id=any(${missingDependencyIds}::text[])`;
    for (const row of rows) rawIds.set(row.external_id, row.id);
  }
  const link=async(table:string,id:string,externalId:string)=>{
    const rawId=rawIds.get(externalId);if(!rawId)return;
    await tx`insert into public.provenance(user_id,raw_record_id,target_table,target_id,data) select ${userId},${rawId},${table},${id},${tx.json({provider:"garmin",externalId})} where not exists(select 1 from public.provenance where user_id=${userId} and raw_record_id=${rawId} and target_table=${table} and target_id=${id})`;
  };
  const changedDates=new Set<string>();
  for(const metric of result.metrics){
    const externalId=metric.source.externalId;if(!externalId)throw new Error("MISSING_SOURCE_ID");
    const [prior]=await tx`select date,known_at::text as knowledge_version,data->>'quality' as quality from public.daily_metrics where user_id=${userId} and source_provider='garmin' and external_id=${externalId} and code=${metric.code}`;
    if (metric.code === "heart_rate_overnight_average" && metric.quality === "calculated" && prior?.quality === "observed") continue;
    const dependencies = metric.rawDependencies ?? [];
    if (dependencies.some(id => !rawIds.has(id))) throw new Error("MISSING_GARMIN_METRIC_DEPENDENCY");
    const raw=result.rawRecords.find(raw=>raw.externalId===externalId);
    const [row]=await tx`insert into public.daily_metrics(user_id,date,code,label,value,unit,data,source,source_provider,external_id,observed_at,local_time_zone) values(${userId},${metric.date},${metric.code},${metric.label},${metric.value},${metric.unit},${tx.json({quality:metric.quality??null})},${tx.json(stableSource(metric.source))},'garmin',${externalId},${raw?.observedAt??null},${raw?.timeZone??timeZone}) on conflict(user_id,source_provider,external_id,code) do update set date=excluded.date,label=excluded.label,value=excluded.value,unit=excluded.unit,data=excluded.data,source=excluded.source,observed_at=excluded.observed_at,local_time_zone=excluded.local_time_zone,updated_at=now() returning id,known_at::text as knowledge_version`;
    await link("daily_metrics",row.id,externalId);
    for (const dependency of dependencies) await link("daily_metrics",row.id,dependency);
    if(!prior||prior.knowledge_version!==row.knowledge_version){changedDates.add(metric.date);if(prior)changedDates.add(dateText(prior.date));}
  }
  for(const sleep of result.sleepSessions){
    const externalId=sleep.source.externalId;if(!externalId)throw new Error("MISSING_SOURCE_ID");
    const [prior]=await tx`select night_date,known_at::text as knowledge_version from public.sleep_sessions where user_id=${userId} and source_provider='garmin' and external_id=${externalId}`;
    const data={deepSeconds:sleep.deepSeconds??null,lightSeconds:sleep.lightSeconds??null,remSeconds:sleep.remSeconds??null,awakeSeconds:sleep.awakeSeconds??null};
    const [row]=await tx`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,duration_seconds,score,data,source,source_provider,external_id,local_time_zone) values(${userId},${sleep.nightDate},${sleep.startAt},${sleep.endAt},${sleep.durationSeconds},${sleep.score},${tx.json(data)},${tx.json(stableSource(sleep.source))},'garmin',${externalId},${timeZone}) on conflict(user_id,source_provider,external_id) do update set night_date=excluded.night_date,start_at=excluded.start_at,end_at=excluded.end_at,duration_seconds=excluded.duration_seconds,score=excluded.score,data=excluded.data,source=excluded.source,local_time_zone=excluded.local_time_zone,updated_at=now() returning id,known_at::text as knowledge_version`;
    await link("sleep_sessions",row.id,externalId);
    if(!prior||prior.knowledge_version!==row.knowledge_version){changedDates.add(sleep.nightDate);if(prior)changedDates.add(dateText(prior.night_date));}
  }
  for(const activity of result.activities){
    const externalId=activity.source.externalId;if(!externalId)throw new Error("MISSING_SOURCE_ID");
    const [prior]=await tx`select (start_at at time zone local_time_zone)::date as date,known_at::text as knowledge_version from public.activities where user_id=${userId} and source_provider='garmin' and external_id=${externalId}`;
    const [row]=await tx`insert into public.activities(user_id,start_at,name,type,duration_seconds,distance_meters,data,source,source_provider,external_id,local_time_zone) values(${userId},${activity.startAt},${activity.name},${activity.type},${Math.round(activity.durationSeconds)},${activity.distanceMeters},${tx.json({averageHeartRate:activity.averageHeartRate??null})},${tx.json(stableSource(activity.source))},'garmin',${externalId},${timeZone}) on conflict(user_id,source_provider,external_id) do update set start_at=excluded.start_at,name=excluded.name,type=excluded.type,duration_seconds=excluded.duration_seconds,distance_meters=excluded.distance_meters,data=excluded.data,source=excluded.source,local_time_zone=excluded.local_time_zone,updated_at=now() returning id,known_at::text as knowledge_version,(start_at at time zone local_time_zone)::date as date`;
    await link("activities",row.id,externalId);
    if(!prior||prior.knowledge_version!==row.knowledge_version){changedDates.add(dateText(row.date));if(prior)changedDates.add(dateText(prior.date));}
  }
  for(const date of changedDates)await invalidateAndScheduleInsightsTx(tx,userId,date);
}
