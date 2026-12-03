import { factorSchema,symptomSchema,type EntryKind,type Metric,type SourceRef } from "../contracts";
import type { ContextObservation } from "../domain/context-analysis";
import type { Transaction } from "../server/db";
import { selectCanonicalMetrics,selectCanonicalSleep } from "../server/source-selection";
import { metricFromRow } from "./persistence";
import { dateOffset,localDate } from "./policy";
import { stayWeatherWindow } from "./weather-windows";

type Row=Record<string,unknown>;
const dateText=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
const stamp=(value:unknown)=>new Date(value as string).getTime();
const providers=new Set(["manual","garmin","sheet","prototype","demo","met","frost"]);
function source(raw:unknown,id:string,knownAt:unknown,at:string):SourceRef|null {
  const value=raw&&typeof raw==="object"?raw as SourceRef:{provider:"manual" as const};
  if(!providers.has(value.provider))return null;
  const times=[stamp(knownAt),...(value.knownAt?[Date.parse(value.knownAt)]:[]),...(value.importedAt?[Date.parse(value.importedAt)]:[])];
  if(times.some(time=>!Number.isFinite(time))||Math.max(...times)>Date.parse(at))return null;
  return {...value,externalId:value.externalId??id,knownAt:new Date(Math.max(...times)).toISOString()};
}
function scalar(value:unknown):value is boolean|number|string|null {return value===null||typeof value==="boolean"||typeof value==="string"||typeof value==="number"&&Number.isFinite(value);}

/** Only normalized, owned, known-at evidence leaves this boundary; notes/names/coordinates are not selected. */
export async function readContextInputsTx(tx:Transaction,userId:string,date:string,at:string){
  const from=dateOffset(date,-42);
  const [profile]=await tx`select * from public.profiles where user_id=${userId}`;
  const [metricRows,entries,sessions,events,versions,stays,weather]=await Promise.all([
    tx`select * from public.daily_metrics where user_id=${userId} and date between ${from} and ${date} and known_at<=${at} and (observed_at is null or observed_at<=${at})`,
    tx`select id,date,kind,energy,quality,factors,symptoms,place_id,place_version_id,source,created_at,updated_at,(created_at<=${at} and updated_at<=${at}) as known_as_of from public.daily_entries where user_id=${userId} and date between ${from} and ${date}`,
    tx`select id,night_date,start_at,end_at,duration_seconds,source,known_at,imported_at from public.sleep_sessions where user_id=${userId} and night_date between ${from} and ${date} and known_at<=${at} and (end_at is null or end_at<=${at})`,
    tx`select id,start_date,end_date,source,created_at,updated_at from public.health_events where user_id=${userId} and start_date<=${date} and (end_date is null or end_date>=${from}) and created_at<=${at} and updated_at<=${at}`,
    tx`select id,place_id,data->>'timeZone' as time_zone,created_at from public.place_versions where user_id=${userId} and created_at<=${at}`,
    tx`select id,place_version_id,start_at,end_at,kind,created_at from public.stays where user_id=${userId} and confirmed and created_at<=${at} and start_at<=${dateOffset(date,2)+"T00:00:00Z"} and end_at>=${dateOffset(from,-1)+"T00:00:00Z"}`,
    tx`select id,date,place_version_id,data,known_at from public.weather_snapshots where user_id=${userId} and date between ${from} and ${date} and known_at<=${at} and data->>'type'='observed' and data->>'source'='frost' order by known_at desc,id`
  ]);
  const versionById=new Map(versions.map(row=>[String(row.id),row]));
  const contexts:ContextObservation[]=[];const metrics:Metric[]=[];const placeKeys=new Set<string>();
  const addPlace=(date:string,kind:EntryKind,ref:SourceRef)=>{const key=`${date}:${kind}`;if(placeKeys.has(key))return;placeKeys.add(key);contexts.push({date,kind,type:"place",code:"known_place",label:"Kjent stedskontekst",value:true,source:ref});};
  const knownSessions:{date:string;startAt:string|null;endAt:string|null;source:SourceRef}[]=[];
  for(const row of metricRows){
    const ref=source(row.source,String(row.id),row.known_at,at);if(!ref)continue;
    const metric=metricFromRow(row);metrics.push({code:metric.code,label:metric.label,value:metric.value,unit:metric.unit,date:metric.date,source:ref,...(typeof metric.quality==="string"?{quality:metric.quality}:{})});
  }
  for(const row of sessions){
    const ref=source(row.source,String(row.id),row.known_at,at);if(!ref)continue;
    metrics.push({code:"sleep_duration",label:"Søvnlengde",date:dateText(row.night_date),value:row.duration_seconds===null?null:Number(row.duration_seconds),unit:"s",source:ref});
    knownSessions.push({date:dateText(row.night_date),startAt:row.start_at?new Date(row.start_at).toISOString():null,endAt:row.end_at?new Date(row.end_at).toISOString():null,source:ref});
  }
  const knownEntries=new Map<string,{row:Row;source:SourceRef}>();
  for(const entry of entries){
    if(!entry.known_as_of)continue;
    const ref=source(entry.source,String(entry.id),entry.updated_at,at);if(!ref)continue;
    const entryDate=dateText(entry.date),kind=entry.kind as EntryKind;knownEntries.set(`${entryDate}:${kind}`,{row:entry,source:ref});
    if(kind==="day")metrics.push({code:"energy",label:"Energi",value:entry.energy===null?null:Number(entry.energy),unit:"score",date:entryDate,source:ref});
    if(kind==="night"&&entry.quality!==null){
      const quality=Number(entry.quality);metrics.push({code:"sleep_quality",label:"Nattkvalitet",value:quality,unit:"score",date:entryDate,source:ref});
      contexts.push({date:entryDate,kind,type:"sleep_quality",code:"sleep_quality",label:"Selvrapportert nattkvalitet",value:quality,unit:"score",source:ref});
    }
    for(const candidate of Array.isArray(entry.factors)?entry.factors:[]){
      const parsed=factorSchema.safeParse(candidate);if(!parsed.success||!scalar(parsed.data.value))continue;
      const factor=parsed.data;contexts.push({date:entryDate,kind,type:"factor",code:factor.code,label:factor.label,value:factor.value,...(factor.unit!==undefined?{unit:factor.unit}:{}),source:ref});
    }
    const symptoms=(Array.isArray(entry.symptoms)?entry.symptoms:[]).filter(item=>symptomSchema.safeParse(item).success);
    if(symptoms.length)contexts.push({date:entryDate,kind,type:"symptom",code:"symptom_count",label:"Registrerte symptomer",value:symptoms.length,unit:"registreringer",source:ref});
    const version=entry.place_version_id?versionById.get(String(entry.place_version_id)):null;
    if(version&&version.place_id===entry.place_id)addPlace(entryDate,kind,{...ref,externalId:String(version.id),label:"Eksplisitt stedversjon",knownAt:new Date(Math.max(stamp(entry.updated_at),stamp(version.created_at),Date.parse(ref.knownAt!))).toISOString()});
  }
  for(const event of events){
    const ref=source(event.source,String(event.id),event.updated_at,at);if(!ref)continue;
    const start=dateText(event.start_date),end=event.end_date?dateText(event.end_date):date;
    for(let offset=0;offset<=42;offset++){
      const activeDate=dateOffset(from,offset);if(activeDate<start||activeDate>end)continue;
      contexts.push({date:activeDate,kind:"day",type:"event",code:`active_event:${String(event.id)}`,label:"Registrert aktiv hendelse",value:true,source:ref});
    }
  }
  for(let offset=0;offset<=42;offset++){
    const activeDate=dateOffset(from,offset);
    const sleep=selectCanonicalSleep(knownSessions.filter(session=>session.date===activeDate));
    const sleepWindow=sleep?.startAt&&sleep.endAt?{startAt:sleep.startAt,endAt:sleep.endAt}:null;
    for(const kind of ["day","night"] as const){
      if(entries.some(entry=>dateText(entry.date)===activeDate&&entry.kind===kind&&entry.place_id))continue;
      const eligible=stays.filter(stay=>{
        const version=versionById.get(String(stay.place_version_id));if(!version||typeof version.time_zone!=="string"||stay.kind!==kind&&stay.kind!=="both")return false;
        const bounds=stayWeatherWindow(activeDate,kind,version.time_zone,{startAt:new Date(stay.start_at).toISOString(),endAt:new Date(stay.end_at).toISOString()},sleepWindow);
        return !!bounds&&Date.parse(bounds.window.endAt)<=Date.parse(at);
      });
      if(eligible.length!==1)continue;
      const stay=eligible[0],version=versionById.get(String(stay.place_version_id))!;
      addPlace(activeDate,kind,{provider:"manual",externalId:String(version.id),label:"Bekreftet stedversjon",knownAt:new Date(Math.max(stamp(stay.created_at),stamp(version.created_at))).toISOString()});
    }
  }
  const weatherKeys=new Set<string>();
  for(const snapshot of weather){
    const data=snapshot.data as Row,kind=data.kind as EntryKind,weatherDate=dateText(snapshot.date);
    if(!["day","night"].includes(kind)||typeof data.cloudCover!=="number"||!Number.isFinite(data.cloudCover)||data.cloudCover<0||data.cloudCover>100)continue;
    const units=data.units as Row|undefined;if(units?.cloudCover!=="%")continue;
    const observedAt=typeof data.observedAt==="string"?data.observedAt:null;
    if(!observedAt||!Number.isFinite(Date.parse(observedAt))||Date.parse(observedAt)>Date.parse(at))continue;
    const window=data.timeWindow as Row|undefined;
    if(!window||typeof window.startAt!=="string"||typeof window.endAt!=="string"||!Number.isFinite(Date.parse(window.startAt))||!Number.isFinite(Date.parse(window.endAt))||Date.parse(window.endAt)<=Date.parse(window.startAt)||Date.parse(window.endAt)>Date.parse(at)||Date.parse(observedAt)<Date.parse(window.startAt)||Date.parse(observedAt)>=Date.parse(window.endAt))continue;
    const version=versionById.get(String(snapshot.place_version_id));if(!version||typeof version.time_zone!=="string")continue;
    const observedDate=localDate(new Date(observedAt),version.time_zone);
    if(kind==="day"?observedDate!==weatherDate:observedDate!==weatherDate&&observedDate!==dateOffset(weatherDate,-1))continue;
    const entry=entries.find(row=>dateText(row.date)===weatherDate&&row.kind===kind);
    const known=knownEntries.get(`${weatherDate}:${kind}`);
    let placeSource:SourceRef|null=null;
    if(entry?.place_id){
      if(!known||entry.place_version_id!==snapshot.place_version_id||version.place_id!==entry.place_id)continue;
      placeSource={...known.source,externalId:String(version.id),label:"Eksplisitt stedversjon"};
    }else{
      const eligible=stays.filter(stay=>(stay.kind===kind||stay.kind==="both")&&versionById.has(String(stay.place_version_id))&&stamp(stay.start_at)<=Date.parse(window.startAt as string)&&stamp(stay.end_at)>=Date.parse(window.endAt as string));
      if(eligible.length!==1||eligible[0].place_version_id!==snapshot.place_version_id)continue;
      placeSource={provider:"manual",externalId:String(version.id),label:"Bekreftet stedversjon",knownAt:new Date(Math.max(stamp(eligible[0].created_at),stamp(version.created_at))).toISOString()};
    }
    const key=`${weatherDate}:${kind}`;if(weatherKeys.has(key))continue;weatherKeys.add(key);
    const coverage=typeof data.coverage==="number"&&Number.isFinite(data.coverage)?data.coverage:0;
    contexts.push({date:weatherDate,kind,type:"weather",code:"cloud_cover",label:"Målt skydekke",value:data.cloudCover,unit:"%",coverage,weatherType:"observed",observedAt,source:{provider:"frost",externalId:String(snapshot.id),knownAt:new Date(snapshot.known_at).toISOString()}});
    if(!known?.row.place_version_id&&placeSource)addPlace(weatherDate,kind,placeSource);
  }
  const dates=[...new Set(metrics.map(metric=>metric.date))];
  const selected=dates.flatMap(day=>selectCanonicalMetrics(metrics.filter(metric=>metric.date===day)));
  return {profile,selected,contexts};
}
