import 'server-only';
import type { Metric,SourceRef } from '@/contracts';
import { buildEventMetricSeries,eventMetricWindow,type EventMetricsView } from '@/domain/event-metrics';
import { getDb } from './db';
import { selectCanonicalMetrics,selectCanonicalSleep } from './source-selection';
import { assertTimeZone,HttpError } from './validation';

const dateText=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
const timeText=(value:unknown)=>new Date(String(value)).toISOString();
/** All records are imported database observations; this path never contacts Garmin. */
export async function getEventMetrics(userId:string,eventId:string,timeZone:string,query:{from?:string;to?:string}={},now=new Date()):Promise<EventMetricsView>{
  assertTimeZone(timeZone);
  const db=getDb();
  const [event]=await db`select start_date,end_date from public.health_events where user_id=${userId} and id=${eventId}`;
  if(!event)throw new HttpError(404,'NOT_FOUND','Hendelsen finnes ikke.');
  const eventInterval={from:dateText(event.start_date),to:event.end_date?dateText(event.end_date):null};
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  let window:ReturnType<typeof eventMetricWindow>;
  try{window=eventMetricWindow(eventInterval,today,query);}catch{throw new HttpError(400,'INVALID_RANGE','Velg inntil 366 dager innenfor hendelsens datointervall.');}
  const [metricRows,sleepRows]=await Promise.all([
    db`select date,code,value,unit,source,known_at from public.daily_metrics where user_id=${userId} and source_provider='garmin' and date>=${window.from} and date<=${window.to} and (observed_at is null or observed_at<=${now.toISOString()}) order by date,id`,
    db`select night_date,duration_seconds,score,source,known_at from public.sleep_sessions where user_id=${userId} and source_provider='garmin' and night_date>=${window.from} and night_date<=${window.to} and (start_at is null or start_at<=${now.toISOString()}) and (end_at is null or end_at<=${now.toISOString()}) order by night_date,id`,
  ]);
  const byDate=new Map<string,Metric[]>();
  const add=(metric:Metric)=>{const existing=byDate.get(metric.date)??[];existing.push(metric);byDate.set(metric.date,existing);};
  for(const row of metricRows)add({date:dateText(row.date),code:String(row.code),label:String(row.code),value:row.value===null?null:Number(row.value),unit:String(row.unit),source:{...row.source,provider:'garmin',knownAt:timeText(row.known_at)}});
  const sleepDates=new Set(sleepRows.map(row=>dateText(row.night_date)));
  for(const date of sleepDates){
    const sleep=selectCanonicalSleep(sleepRows.filter(row=>dateText(row.night_date)===date).map(row=>({durationSeconds:row.duration_seconds===null?null:Number(row.duration_seconds),score:row.score===null?null:Number(row.score),source:{...row.source,provider:'garmin',knownAt:timeText(row.known_at)} as SourceRef})));
    if(!sleep)continue;
    // Session columns and daily metrics describe the same semantic observations.
    // Use the shared canonical selector when both imports contain them.
    add({date,code:'sleep_duration',label:'Søvnlengde',value:sleep.durationSeconds,unit:'s',source:sleep.source});
    add({date,code:'sleep_score',label:'Søvnscore',value:sleep.score,unit:'score',source:sleep.source});
  }
  const metrics=[...byDate.values()].flatMap(rows=>selectCanonicalMetrics(rows));
  return {eventId,provider:'garmin',timeZone,eventInterval,displayedInterval:{from:window.from,to:window.to},endUnknown:window.endUnknown,previousFrom:window.previousFrom,nextFrom:window.nextFrom,series:buildEventMetricSeries(window.from,window.to,metrics)};
}
