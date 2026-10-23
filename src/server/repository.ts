import "server-only";
import type { DailyEntry, DayView, EntryInput, EntryKind, Place, ProfileView, UserProfile, ConnectionView, Insight, SourceRef } from "@/contracts";
import { entryInputSchema } from "@/contracts";
import { getDb, type Transaction } from "./db";
import { HttpError, assertLocalDate } from "./validation";
import { jobView } from "./queue";
import { selectCanonicalActivities,selectCanonicalMetrics,selectCanonicalSleep } from "./source-selection";
import { invalidateAndScheduleInsightsTx } from "./insight-refresh";
import { calculateMoon } from "../domain/moon";
import { stayWeatherWindow } from "../worker/weather-windows";

type Row=Record<string,unknown>;
const iso=(value:unknown)=>new Date(value as string).toISOString();
const dateString=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
export function entryView(r:Row):DailyEntry {return {id:String(r.id),date:dateString(r.date),kind:r.kind as EntryKind,revision:Number(r.revision),energy:r.energy as number|null,quality:r.quality as number|null,note:String(r.note),factors:r.factors as DailyEntry["factors"],symptoms:r.symptoms as DailyEntry["symptoms"],placeId:r.place_id as string|null,rememberedLater:Boolean(r.remembered_later),source:r.source as DailyEntry["source"],createdAt:iso(r.created_at),updatedAt:iso(r.updated_at)};}
export function placeView(r:Row):Place {return {id:String(r.id),name:String(r.name),latitude:r.latitude as number|null,longitude:r.longitude as number|null,timeZone:String(r.time_zone),favorite:Boolean(r.favorite),archived:Boolean(r.archived),version:Number(r.version)};}
export function connectionView(r:Row):ConnectionView{return {id:String(r.id),provider:String(r.provider),status:r.status as ConnectionView["status"],lastSyncedAt:r.last_synced_at?iso(r.last_synced_at):null,expiresAt:r.expires_at?iso(r.expires_at):null,error:r.error as string|null};}
export async function saveEntry(userId:string,input:EntryInput,timeZone:string):Promise<DailyEntry> {
  assertLocalDate(input.date,timeZone);
  return await getDb().begin(async tx=>saveEntryTx(tx,userId,input)) as DailyEntry;
}
export async function saveEntryTx(tx:Transaction,userId:string,input:EntryInput,historicalPlaceVersionId?:string|null,source?:SourceRef):Promise<DailyEntry> {
  input=entryInputSchema.strict().parse(input);
  // Profile lock serializes first insert, request replay and account deletion.
  const [profile]=await tx`select user_id,time_zone from public.profiles where user_id=${userId} for update`;
  if(!profile)throw new HttpError(404,"ACCOUNT_MISSING","Kontoen finnes ikke.");
  assertLocalDate(input.date,profile.time_zone);
  const [replay]=await tx`select * from public.entry_revisions where user_id=${userId} and request_id=${input.requestId}`;
  if(replay) {
    if(dateString(replay.snapshot.date)!==input.date||replay.snapshot.kind!==input.kind) throw new HttpError(409,"REQUEST_ID_REUSED","Forespørsels-ID er allerede brukt.");
    const {placeVersionId: _placeVersionId,...view}=replay.snapshot;
    void _placeVersionId;
    return view as DailyEntry;
  }
  const [old]=await tx`select * from public.daily_entries where user_id=${userId} and date=${input.date} and kind=${input.kind} for update`;
  if((old?.revision??0)!==(input.expectedRevision??0))throw new HttpError(409,"REVISION_CONFLICT","Registreringen er endret. Last inn på nytt.");
  let placeVersionId:string|null=null;
  if(input.placeId){
    const [place]=await tx`select id,version from public.places where user_id=${userId} and id=${input.placeId}`;
    if(!place)throw new HttpError(400,"INVALID_PLACE","Stedet finnes ikke.");
    if(historicalPlaceVersionId){const [version]=await tx`select id from public.place_versions where user_id=${userId} and place_id=${input.placeId} and id=${historicalPlaceVersionId}`;if(!version)throw new HttpError(400,"INVALID_PLACE_VERSION","Stedversjonen finnes ikke.");placeVersionId=version.id;}
    else if(old?.place_id===input.placeId)placeVersionId=old.place_version_id;
    else {const [version]=await tx`select id from public.place_versions where user_id=${userId} and place_id=${input.placeId} and version=${place.version}`;placeVersionId=version?.id??null;}
  }
  const revision=Number(old?.revision??0)+1;
  const updatedAt=new Date();
  const revisionSource:SourceRef={provider:"manual",label:"Manuell registrering",...source,knownAt:updatedAt.toISOString()};
  const values={energy:input.energy??null,quality:input.quality??null,note:input.note,factors:tx.json(input.factors),symptoms:tx.json(input.symptoms),place_id:input.placeId??null,place_version_id:placeVersionId,remembered_later:input.rememberedLater,revision,source:tx.json(revisionSource as never),updated_at:updatedAt};
  const [row]=old?await tx`update public.daily_entries set ${tx(values)} where user_id=${userId} and id=${old.id} returning *`:await tx`insert into public.daily_entries ${tx({...values,user_id:userId,date:input.date,kind:input.kind})} returning *`;
  const snapshot=entryView(row);
  await tx`insert into public.entry_revisions(user_id,entry_id,revision,request_id,snapshot,prior_snapshot) values(${userId},${row.id},${revision},${input.requestId},${tx.json({...snapshot,placeVersionId} as never)},${old?tx.json({...entryView(old),placeVersionId:old.place_version_id} as never):null})`;
  await tx`delete from public.factor_logs where user_id=${userId} and entry_id=${row.id}`;
  await tx`delete from public.symptom_logs where user_id=${userId} and entry_id=${row.id}`;
  for(const factor of input.factors)await tx`insert into public.factor_logs(user_id,entry_id,code,data) values(${userId},${row.id},${factor.code},${tx.json(factor)})`;
  for(const symptom of input.symptoms)await tx`insert into public.symptom_logs(user_id,entry_id,code,data) values(${userId},${row.id},${symptom.code},${tx.json(symptom)})`;
  await invalidateAndScheduleInsightsTx(tx,userId,input.date);
  return snapshot;
}
export async function undoEntry(userId:string,id:string,revision:number,requestId:string) {
  return getDb().begin(async tx=>{
    await tx`select user_id from public.profiles where user_id=${userId} for update`;
    const [replay]=await tx`select id from public.entry_revisions where user_id=${userId} and request_id=${requestId}`;if(replay)return;
    const [row]=await tx`select * from public.daily_entries where user_id=${userId} and id=${id} for update`;
    if(!row)throw new HttpError(404,"NOT_FOUND","Registreringen finnes ikke.");
    if(row.revision!==revision)throw new HttpError(409,"REVISION_CONFLICT","Nyere endringer kan ikke overskrives ved angre.");
    const [target]=await tx`select prior_snapshot from public.entry_revisions where user_id=${userId} and entry_id=${id} and revision=${revision}`;
    const prior=target?.prior_snapshot as (DailyEntry&{placeVersionId?:string|null})|null;
    await saveEntryTx(tx,userId,{date:dateString(row.date),kind:row.kind,energy:prior?.energy??null,quality:prior?.quality??null,note:prior?.note??"",factors:prior?.factors??[],symptoms:prior?.symptoms??[],placeId:prior?.placeId??null,rememberedLater:prior?.rememberedLater??false,expectedRevision:revision,requestId},prior?.placeVersionId);
  });
}
export async function getDay(userId:string,date:string,kind:EntryKind):Promise<DayView>{
  const db=getDb();
  const [[entry],metrics,sleep,activities,events,[zoneContext]]=await Promise.all([
    db`select * from public.daily_entries where user_id=${userId} and date=${date} and kind=${kind}`,
    db`select * from public.daily_metrics where user_id=${userId} and date=${date}`,
    db`select * from public.sleep_sessions where user_id=${userId} and night_date=${date}`,
    db`select * from public.activities where user_id=${userId} and (start_at at time zone local_time_zone)::date=${date} order by start_at`,
    db`select * from public.health_events where user_id=${userId} and start_date<=${date} and (end_date is null or end_date>=${date})`,
    db`select p.time_zone,(select v.data->>'timeZone' from public.daily_entries e join public.place_versions v on v.user_id=e.user_id and v.id=e.place_version_id where e.user_id=p.user_id and e.date=${date} and e.kind=${kind}) as entry_time_zone from public.profiles p where p.user_id=${userId}`
  ]);
  const chosenSleep=selectCanonicalSleep(sleep.map(r=>({...r.data,id:r.id,nightDate:dateString(r.night_date),startAt:r.start_at?iso(r.start_at):null,endAt:r.end_at?iso(r.end_at):null,durationSeconds:r.duration_seconds,score:r.score,source:{...r.source,knownAt:iso(r.known_at)}})));
  const measuredWindow=kind==="night"&&chosenSleep?.startAt&&chosenSleep.endAt&&Date.parse(chosenSleep.endAt)>Date.parse(chosenSleep.startAt);
  const nightStart=measuredWindow?chosenSleep.startAt:null; const nightEnd=measuredWindow?chosenSleep.endAt:null;
  // A stay must cover the measured sleep, or the entire conservative local
  // night/day window. Arrival on D's evening never establishes night-to D.
  const weather=await db`select w.* from public.weather_snapshots w where w.user_id=${userId} and w.date=${date} and (w.data->>'kind' is null or w.data->>'kind'=${kind}) and (
    w.place_version_id in (select e.place_version_id from public.daily_entries e where e.user_id=${userId} and e.date=${date} and e.kind=${kind})
    or (not exists(select 1 from public.daily_entries e where e.user_id=${userId} and e.date=${date} and e.kind=${kind} and e.place_id is not null)
      and w.place_version_id in (
        select s.place_version_id from public.stays s join public.place_versions v on v.user_id=s.user_id and v.id=s.place_version_id
        where s.user_id=${userId} and s.confirmed and s.kind in (${kind},'both')
          and s.start_at<=case when ${kind}='night' then coalesce(${nightStart}::timestamptz,((${date}::date-1)+time '18:00') at time zone (v.data->>'timeZone')) else ${date}::date::timestamp at time zone (v.data->>'timeZone') end
          and (s.end_at is null or s.end_at>=case when ${kind}='night' then coalesce(${nightEnd}::timestamptz,(${date}::date+time '12:00') at time zone (v.data->>'timeZone')) else (${date}::date+1)::timestamp at time zone (v.data->>'timeZone') end)
      ))) order by case w.data->>'type' when 'manual' then 0 when 'observed' then 1 else 2 end,w.known_at desc limit 1`;
  let moonZone=zoneContext?.entry_time_zone??weather[0]?.data?.timeZone;
  if(!moonZone){
    const stays=await db`select s.start_at,s.end_at,v.data->>'timeZone' as time_zone from public.stays s join public.place_versions v on v.user_id=s.user_id and v.id=s.place_version_id where s.user_id=${userId} and s.confirmed and s.kind in (${kind},'both') and s.start_at<${date}::date+interval '2 days' and (s.end_at is null or s.end_at>${date}::date-interval '2 days') order by s.start_at desc,s.id`;
    const measured=nightStart&&nightEnd?{startAt:nightStart,endAt:nightEnd}:null;
    moonZone=stays.find(stay=>stayWeatherWindow(date,kind,stay.time_zone,{startAt:iso(stay.start_at),endAt:stay.end_at?iso(stay.end_at):null},measured))?.time_zone??zoneContext?.time_zone;
  }
  return {date,kind,entry:entry?entryView(entry):null,moon:moonZone?calculateMoon(date,moonZone):null,
    metrics:selectCanonicalMetrics(metrics.map(r=>({...r.data,code:r.code,label:r.label||r.code,value:r.value,unit:r.unit,date:dateString(r.date),source:{...r.source,knownAt:iso(r.known_at)}}))),
    sleep:chosenSleep,
    activities:selectCanonicalActivities(activities.map(r=>({...r.data,id:r.id,name:r.name,type:r.type,startAt:iso(r.start_at),durationSeconds:r.duration_seconds,distanceMeters:r.distance_meters,source:{...r.source,knownAt:iso(r.known_at)}}))),
    weather:weather[0]?.data??null,events:events.map(eventView)};
}
export function eventView(r:Row):DayView["events"][number]{return {id:String(r.id),type:r.type as "illness",title:String(r.title),startDate:dateString(r.start_date),endDate:r.end_date?dateString(r.end_date):null,notes:String(r.notes),symptoms:r.symptoms as never,source:r.source as never};}
export async function getConnections(userId:string){const rows=await getDb()`select * from private.connections where user_id=${userId}`;return rows.map(connectionView);}
export async function getInsights(userId:string,from:string,to:string):Promise<Insight[]>{const rows=await getDb()`select * from public.insight_snapshots where user_id=${userId} and date between ${from} and ${to} order by date desc,version desc`;return rows.map(r=>({...r.data,id:r.id,date:dateString(r.date),version:r.version,superseded:r.superseded,generatedAt:iso(r.known_at)}));}
export async function getProfile(profile:UserProfile):Promise<ProfileView>{const rows=await getDb()`select * from public.clinical_records where user_id=${profile.userId} order by created_at`;const group=(kind:string)=>rows.filter(r=>r.kind===kind).map(r=>({...r.data,id:r.id,kind:r.kind}));return {profile,conditions:group("condition"),regimens:group("regimen"),labResults:group("lab"),goals:group("goal"),preferences:group("preference"),archive:group("archive")};}
export async function getDashboard(profile:UserProfile,date:string){const day=await getDay(profile.userId,date,"day");const insights=await getInsights(profile.userId,date,date);const current=insights.filter(i=>!i.superseded);const jobs=await getDb()`select * from private.jobs where user_id=${profile.userId} order by created_at desc limit 10`;return {...day,profile,insight:current.find(i=>i.category==="possible_relationship")??current.find(i=>i.category==="observation")??current[0]??null,recentEvents:day.events,connections:await getConnections(profile.userId),jobs:jobs.map(jobView)};}
