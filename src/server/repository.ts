import "server-only";
import { personalFactorDefinitions } from "@/domain/factors";
import { getReviewedWorkoutMappings } from "./workout-reconciliation";
import type { LegacyClinicalSource } from "../domain/legacy-workouts";
import { clinicalRecordView } from "./health-records";
import {listLabGroups} from './lab-groups';
import type { DailyEntry, DayView, DayContextView, Metric, EntryInput, EntryKind, ProfileView, UserProfile, ConnectionView, Insight, InsightListItem, InsightListPage, SourceRef, SleepSession, TimeZoneSource } from "@/contracts";
import { entryInputSchema } from "@/contracts";
import { getDb, type Transaction } from "./db";
import { HttpError, assertLocalDate,assertCalendarDate } from "./validation";
import { jobView,enqueueJobTx } from "./queue";
import { registrationContext,entryPlaceContext } from "./registration-context";
export { placeView } from "./places";
import { selectCanonicalActivities,selectCanonicalMetrics,selectCanonicalSleep } from "./source-selection";
import { invalidateAndScheduleInsightsTx } from "./insight-refresh";
import { calculateMoon } from "../domain/moon";
import { garminHrvContext } from "../domain/garmin-hrv";
import { readHistoryRange } from "../domain/history-read";
import { dayStayWeatherWindow,stayWeatherWindow } from "../worker/weather-windows";
import { localDate,localDayWindow } from "../worker/policy";
import { validateCaptureRefsTx,recordCaptureSaveTx } from "./capture-receipts";
import { reconciliationDataHash } from "../lib/reconciliation-hash";
import { historyMeasurementPeriod } from "../lib/history-chart";
import { isSleepDuration } from "../lib/metric-display";

type Row=Record<string,unknown>;
const iso=(value:unknown)=>new Date(value as string).toISOString();
const dateString=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
export function entryView(r:Row):DailyEntry {return {id:String(r.id),date:dateString(r.date),kind:r.kind as EntryKind,sleepingArrangement:r.kind==="night"?(r.sleeping_arrangement as DailyEntry["sleepingArrangement"])??null:null,revision:Number(r.revision),energy:r.energy as number|null,quality:r.quality as number|null,note:String(r.note),factors:r.factors as DailyEntry["factors"],symptoms:r.symptoms as DailyEntry["symptoms"],placeId:r.place_id as string|null,placeVersionId:r.place_version_id as string|null,timeZone:r.local_time_zone as string,timeZoneSource:r.time_zone_source as TimeZoneSource,rememberedLater:Boolean(r.remembered_later),source:r.source as DailyEntry["source"],createdAt:iso(r.created_at),updatedAt:iso(r.updated_at)};}
export function connectionView(r:Row):ConnectionView{return {id:String(r.id),provider:String(r.provider),status:r.status as ConnectionView["status"],lastSyncedAt:r.last_synced_at?iso(r.last_synced_at):null,expiresAt:r.expires_at?iso(r.expires_at):null,error:r.error as string|null};}
export async function saveEntry(userId:string,input:EntryInput,_timeZone:string):Promise<DailyEntry> {
  void _timeZone;
  return await getDb().begin(async tx=>saveEntryTx(tx,userId,input)) as DailyEntry;
}
export async function saveEntryTx(tx:Transaction,userId:string,input:EntryInput,historicalPlaceVersionId?:string|null,source?:SourceRef,restoreContext?:{timeZone:string;timeZoneSource:TimeZoneSource}):Promise<DailyEntry> {
  input=entryInputSchema.strict().parse(input);
  assertCalendarDate(input.date);
  // Profile lock serializes first insert, request replay and account deletion.
  const [profile]=await tx`select * from public.profiles where user_id=${userId} for update`;
  if(!profile)throw new HttpError(404,"ACCOUNT_MISSING","Kontoen finnes ikke.");
  const [replay]=await tx`select * from public.entry_revisions where user_id=${userId} and request_id=${input.requestId}`;
  if(replay) {
    if(dateString(replay.snapshot.date)!==input.date||replay.snapshot.kind!==input.kind) throw new HttpError(409,"REQUEST_ID_REUSED","Forespørsels-ID er allerede brukt.");
    return {...replay.snapshot,timeZone:replay.snapshot.timeZone??replay.snapshot_time_zone,timeZoneSource:replay.snapshot.timeZoneSource??replay.snapshot_time_zone_source} as DailyEntry;
  }
  const [old]=await tx`select * from public.daily_entries where user_id=${userId} and date=${input.date} and kind=${input.kind} for update`;
  if((old?.revision??0)!==(input.expectedRevision??0))throw new HttpError(409,"REVISION_CONFLICT","Registreringen er endret. Last inn på nytt.");
  const context=await entryPlaceContext(tx,userId,input.placeId??null,historicalPlaceVersionId??input.placeVersionId,old,historicalPlaceVersionId!==undefined);
  const placeVersionId=context.placeVersionId;
  const timeZone=restoreContext?.timeZone??context.timeZone;
  const timeZoneSource=restoreContext?.timeZoneSource??context.timeZoneSource;
  assertLocalDate(input.date,timeZone);
  await validateCaptureRefsTx(tx,userId,input,{timeZone,placeVersionId});
  const revision=Number(old?.revision??0)+1;
  const updatedAt=new Date();
  const revisionSource:SourceRef={provider:"manual",label:"Manuell registrering",...source,knownAt:updatedAt.toISOString()};
  // Legacy clients omit this field. Only explicit null clears an existing answer.
  const sleepingArrangement=input.kind==="night"?(input.sleepingArrangement===undefined?old?.sleeping_arrangement??null:input.sleepingArrangement):null;
  const values={energy:input.energy??null,quality:input.quality??null,sleeping_arrangement:sleepingArrangement,note:input.note,factors:tx.json(input.factors),symptoms:tx.json(input.symptoms),place_id:input.placeId??null,place_version_id:placeVersionId,local_time_zone:timeZone,time_zone_source:timeZoneSource,remembered_later:input.date<localDate(updatedAt,timeZone),revision,source:tx.json(revisionSource as never),updated_at:updatedAt};
  const [row]=old?await tx`update public.daily_entries set ${tx(values)} where user_id=${userId} and id=${old.id} returning *`:await tx`insert into public.daily_entries ${tx({...values,user_id:userId,date:input.date,kind:input.kind})} returning *`;
  const snapshot=entryView(row);
  await recordCaptureSaveTx(tx,userId,input,snapshot,old?entryView(old):null);
  await tx`insert into public.entry_revisions(user_id,entry_id,revision,request_id,snapshot,prior_snapshot,snapshot_time_zone,snapshot_time_zone_source,prior_time_zone,prior_time_zone_source) values(${userId},${row.id},${revision},${input.requestId},${tx.json(snapshot as never)},${old?tx.json(entryView(old) as never):null},${timeZone},${timeZoneSource},${old?.local_time_zone??null},${old?.time_zone_source??null})`;
  await tx`delete from public.factor_logs where user_id=${userId} and entry_id=${row.id}`;
  await tx`delete from public.symptom_logs where user_id=${userId} and entry_id=${row.id}`;
  for(const factor of input.factors)await tx`insert into public.factor_logs(user_id,entry_id,code,data) values(${userId},${row.id},${factor.code},${tx.json(factor)})`;
  for(const symptom of input.symptoms)await tx`insert into public.symptom_logs(user_id,entry_id,code,data) values(${userId},${row.id},${symptom.code},${tx.json(symptom)})`;
  await invalidateAndScheduleInsightsTx(tx,userId,input.date);
  if(!profile.is_demo&&placeVersionId){
    const [pending]=await tx`select id from private.jobs where user_id=${userId} and kind='sync_weather' and status in ('queued','running') and account_generation=${profile.account_generation} and payload->>'date'=${input.date} limit 1`;
    if(!pending)await enqueueJobTx(tx,userId,"sync_weather",{date:input.date,timeZone});
  }
  return snapshot;
}
export async function undoEntry(userId:string,id:string,revision:number,requestId:string) {
  await getDb().begin(tx => undoEntryTx(tx, userId, id, revision, requestId));
}
export async function undoEntryTx(tx:Transaction,userId:string,id:string,revision:number,requestId:string,source?:SourceRef) {
    await tx`select user_id from public.profiles where user_id=${userId} for update`;
    const [replay]=await tx`select id from public.entry_revisions where user_id=${userId} and request_id=${requestId}`;if(replay)return;
    const [row]=await tx`select * from public.daily_entries where user_id=${userId} and id=${id} for update`;
    if(!row)throw new HttpError(404,"NOT_FOUND","Registreringen finnes ikke.");
    if(row.revision!==revision)throw new HttpError(409,"REVISION_CONFLICT","Nyere endringer kan ikke overskrives ved angre.");
    const [target]=await tx`select prior_snapshot,prior_time_zone,prior_time_zone_source from public.entry_revisions where user_id=${userId} and entry_id=${id} and revision=${revision}`;
    const prior=target?.prior_snapshot as (DailyEntry&{placeVersionId?:string|null})|null;
    const zone=prior?.timeZone??target?.prior_time_zone;
    return saveEntryTx(tx,userId,{date:dateString(row.date),kind:row.kind,energy:prior?.energy??null,quality:prior?.quality??null,sleepingArrangement:prior?.sleepingArrangement??null,note:prior?.note??"",factors:prior?.factors??[],symptoms:prior?.symptoms??[],placeId:prior?.placeId??null,rememberedLater:prior?.rememberedLater??false,expectedRevision:revision,requestId},prior?.placeVersionId,source,zone?{timeZone:zone,timeZoneSource:prior?.timeZoneSource??target.prior_time_zone_source}:undefined);
}
function dayMetricViews(rows:Row[]):Metric[] {
  return selectCanonicalMetrics(rows.map(row=>({...row.data as Metric,code:String(row.code),label:String(row.label||row.code),value:row.value as number|null,unit:String(row.unit),date:dateString(row.date),source:{...row.source as SourceRef,knownAt:iso(row.known_at)}})));
}

function groupRowsByDate<T>(rows: T[], dateOf: (row: T) => unknown) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const date = dateString(dateOf(row));
    const group = groups.get(date);
    if (group) group.push(row);
    else groups.set(date, [row]);
  }
  return groups;
}

function sleepView(row: Row): SleepSession {
  const restlessness = ["EXCELLENT", "GOOD", "FAIR", "POOR"].includes(String(row.restlessness))
    ? row.restlessness as SleepSession["restlessness"] : undefined;
  return {
    ...row.data as Partial<SleepSession>, id: String(row.id), nightDate: dateString(row.night_date),
    startAt: row.start_at ? iso(row.start_at) : null, endAt: row.end_at ? iso(row.end_at) : null,
    durationSeconds: row.duration_seconds as number | null, score: row.score as number | null,
    timeZone: row.local_time_zone as string, restlessness, source: { ...row.source as SourceRef, knownAt: iso(row.known_at) },
  };
}

/** Chart-only projection. Date cards still use the full history route, including activities and source context. */
async function readHistoryTrends(userId: string, from: string, to: string, span: number, source: SourceRef["provider"] | null, signal?: AbortSignal) {
  const db = getDb();
  const [metricRows, sleepRows, ratings] = await Promise.all([
    db`select m.*, r.data#>'{payload,hrvSummary}' as hrv_summary
      from public.daily_metrics m
      left join public.raw_records r on m.code='hrv_7day' and m.unit='ms'
        and m.source_provider='garmin' and r.user_id=m.user_id and r.source_provider=m.source_provider
        and r.external_id=m.external_id and r.external_id='hrv:'||m.date::text
        and r.data->>'kind'='hrv' and r.data->>'localDate'=m.date::text
      where m.user_id=${userId} and m.date between ${from} and ${to}
        and (${source}::text is null or m.source_provider=${source})`,
    db`select * from public.sleep_sessions where user_id=${userId} and night_date between ${from} and ${to}
      and (${source}::text is null or source_provider=${source})`,
    db`select date,kind,energy,quality,source from public.daily_entries where user_id=${userId} and date between ${from} and ${to}
      and (${source}::text is null or source->>'provider'=${source})`,
  ]);
  signal?.throwIfAborted();
  const metrics = groupRowsByDate(metricRows, row => row.date);
  const sleeps = groupRowsByDate(sleepRows, row => row.night_date);
  const ratingByPeriod = new Map(ratings.map(rating => [`${dateString(rating.date)}:${rating.kind}`, rating]));
  return readHistoryRange<DayView>(from, span, async (date, kind) => {
    const night = kind === "night";
    const sleep = night ? selectCanonicalSleep((sleeps.get(date) ?? []).map(sleepView)) : null;
    const metricRowsForDate = metrics.get(date) ?? [];
    const readings = dayMetricViews(metricRowsForDate).filter(metric => historyMeasurementPeriod(metric.code) === kind);
    const rollingHrv = night ? readings.find(metric => metric.code === "hrv_7day" && metric.unit === "ms" && metric.source.provider === "garmin") : undefined;
    const rawHrv = rollingHrv && metricRowsForDate.find(row => row.hrv_summary && row.external_id === rollingHrv.source.externalId);
    const garminHrv = rawHrv ? garminHrvContext(rawHrv.hrv_summary, rollingHrv) : null;
    if (sleep?.durationSeconds != null && !readings.some(metric => isSleepDuration(metric) && metric.value != null)) {
      readings.push({ code: "sleep_duration", label: "Søvnlengde", date, value: sleep.durationSeconds, unit: "s", source: sleep.source });
    }
    if (sleep?.score != null && !readings.some(metric => metric.code === "sleep_score" && metric.value != null)) {
      readings.push({ code: "sleep_score", label: "Søvnscore", date, value: sleep.score, unit: "score", source: sleep.source });
    }
    const rating = ratingByPeriod.get(`${date}:${kind}`);
    const value = (night ? rating?.quality : rating?.energy) as number | null | undefined;
    if (rating && value != null) {
      readings.push({ code: night ? "journal_quality" : "journal_energy", label: night ? "Opplevd søvn" : "Energi", date, value, unit: "av 5", source: rating.source as SourceRef });
    }
    return { date, kind, metrics: readings, sleep, entry: null, activities: [], events: [], weather: null, ...(garminHrv?.baseline ? { garminHrv } : {}) };
  }, signal);
}

/** Read shared facts once per request. Period-specific location and weather still use the detail rules. */
async function loadDayRange(userId: string, from: string, to: string) {
  const db = getDb();
  const [entries, metrics, sleep, activities, events, [profile]] = await Promise.all([
    db`select e.*, v.data->>'timeZone' as entry_time_zone from public.daily_entries e
      left join public.place_versions v on v.user_id=e.user_id and v.id=e.place_version_id
      where e.user_id=${userId} and e.date between ${from} and ${to}`,
    db`select * from public.daily_metrics where user_id=${userId} and date between ${from} and ${to}`,
    db`select s.*, r.data#>>'{payload,sleepScores,restlessness,qualifierKey}' as restlessness
      from public.sleep_sessions s
      left join public.raw_records r on r.user_id=s.user_id and r.source_provider='garmin'
        and s.source_provider=r.source_provider and r.external_id=s.external_id
        and r.data->>'localDate'=s.night_date::text
      where s.user_id=${userId} and s.night_date between ${from} and ${to}`,
    db`select a.*,(a.start_at at time zone a.local_time_zone)::date as activity_date,
      l.template_id as workout_template_id,l.revision as workout_revision,l.known_at as workout_known_at,
      coalesce(v.name,t.name) as workout_template_name,l.version_id as workout_version_id,v.version as workout_version_number,
      l.version_origin as workout_version_origin,l.execution_id as workout_execution_id,coalesce(t.archived_at,p.archived_at) as workout_archived_at
      from public.activities a
      left join public.activity_workout_links l on l.user_id=a.user_id and l.activity_id=a.id
      left join public.workout_templates t on t.user_id=l.user_id and t.id=l.template_id
      left join public.workout_versions v on v.user_id=l.user_id and v.id=l.version_id
      left join public.workout_programs p on p.user_id=t.user_id and p.id=t.program_id
      where a.user_id=${userId} and (a.start_at at time zone a.local_time_zone)::date between ${from} and ${to}
      order by a.start_at`,
    db`select * from public.health_events where user_id=${userId} and start_date<=${to} and (end_date is null or end_date>=${from})`,
    db`select time_zone from public.profiles where user_id=${userId}`,
  ]);
  const entryByPeriod = new Map(entries.map(entry => [`${dateString(entry.date)}:${entry.kind}`, entry]));
  const metricsByDate = groupRowsByDate(metrics, row => row.date);
  const sleepByDate = groupRowsByDate(sleep, row => row.night_date);
  const activitiesByDate = groupRowsByDate(activities, row => row.activity_date);
  const eventDates = events.map(event => ({ event, start: dateString(event.start_date), end: event.end_date ? dateString(event.end_date) : null }));
  return (date: string, kind: EntryKind) => {
    const entry = entryByPeriod.get(`${date}:${kind}`);
    return {
      entry,
      metrics: metricsByDate.get(date) ?? [],
      sleep: sleepByDate.get(date) ?? [],
      activities: activitiesByDate.get(date) ?? [],
      events: eventDates.filter(({ start, end }) => start <= date && (end === null || end >= date)).map(({ event }) => event),
      zoneContext: { time_zone: profile?.time_zone, entry_time_zone: entry?.entry_time_zone },
    };
  };
}

type DayRangeRead = Awaited<ReturnType<typeof loadDayRange>>;

export async function getHistory(userId: string, from: string, to: string, signal?: AbortSignal, trends?: { source: SourceRef["provider"] | null }) {
  signal?.throwIfAborted();
  assertCalendarDate(from);
  assertCalendarDate(to);
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (span < 0 || span > 366) throw new HttpError(400, "INVALID_RANGE", "Velg opptil ett år av gangen.");
  if (trends) return readHistoryTrends(userId, from, to, span, trends.source, signal);
  const read = await loadDayRange(userId, from, to);
  return readHistoryRange(from, span, (date, kind) => readDay(userId, date, kind, read), signal);
}

export async function getPersonalFactors(userId: string, kind: EntryKind) {
  const db = getDb();
  const rows = await db<{ code: string; label: string }[]>`
    select f.code, f.data->>'label' as label
    from public.factor_logs f
    join public.daily_entries e on e.user_id=f.user_id and e.id=f.entry_id
    where f.user_id=${userId} and e.kind=${kind} and starts_with(f.code, 'custom_')
      and f.data->>'label' is not null
    group by f.code, f.data->>'label'
    order by count(*) desc, max(f.created_at) desc, f.code`;
  return personalFactorDefinitions(rows, kind);
}

export function getDay(userId: string, date: string, kind: EntryKind) {
  return readDay(userId, date, kind);
}

async function readDay(userId: string, date: string, kind: EntryKind, range?: DayRangeRead): Promise<DayView> {
  assertCalendarDate(date);
  const db = getDb();
  const hrvSourceId = `hrv:${date}`;
  const [contextData, read, [rawHrv]] = await Promise.all([
    registrationContext(db, userId, date, kind),
    range ?? loadDayRange(userId, date, date),
    kind === "day" && !range
      ? db`select data#>'{payload,hrvSummary}' as summary from public.raw_records
        where user_id=${userId} and source_provider='garmin' and external_id=${hrvSourceId}
          and data->>'kind'='hrv' and data->>'localDate'=${date}`
      : [],
  ]);
  const { entry, metrics, sleep, activities, events, zoneContext } = read(date, kind);
  const dayMetrics = dayMetricViews(metrics);
  const garminHrv = rawHrv ? garminHrvContext(rawHrv.summary, dayMetrics.find(metric =>
    metric.code === "hrv_7day" && metric.unit === "ms" && metric.source.provider === "garmin" && metric.source.externalId === hrvSourceId)) : null;
  const chosenSleep=selectCanonicalSleep(sleep.map(sleepView));
  const measuredWindow=kind==="night"&&chosenSleep?.startAt&&chosenSleep.endAt&&Date.parse(chosenSleep.endAt)>Date.parse(chosenSleep.startAt);
  const nightStart=measuredWindow?chosenSleep.startAt:null; const nightEnd=measuredWindow?chosenSleep.endAt:null;
  const context=contextData.context;
  const defaultVersion=!entry&&context.source==="default"&&date===localDate(new Date(),context.timeZone)
    ?context.placeVersionId:null;
  // Daytime summaries may describe a partial stay. Night-to still requires the
  // measured sleep or the complete conservative evening/morning window.
  const weather=await db`select distinct on (w.place_version_id) w.* from public.weather_snapshots w where w.user_id=${userId} and w.date=${date} and (w.data->>'kind' is null or w.data->>'kind'=${kind}) and (
    w.place_version_id in (select e.place_version_id from public.daily_entries e where e.user_id=${userId} and e.date=${date} and e.kind=${kind})
    or (w.place_version_id=${defaultVersion}::uuid and w.data->>'type'='forecast' and w.data->>'windowSource'='default_place')
    or ((${kind}='day' or not exists(select 1 from public.daily_entries e where e.user_id=${userId} and e.date=${date} and e.kind=${kind} and e.place_id is not null))
      and w.place_version_id in (
        select s.place_version_id from public.stays s join public.place_versions v on v.user_id=s.user_id and v.id=s.place_version_id
        where s.user_id=${userId} and s.confirmed and s.kind in (${kind},'both')
          and ((${kind}='day' and s.start_at<(${date}::date+1)::timestamp at time zone (v.data->>'timeZone') and (s.end_at is null or s.end_at>${date}::date::timestamp at time zone (v.data->>'timeZone')))
            or (${kind}='night' and s.start_at<=coalesce(${nightStart}::timestamptz,((${date}::date-1)+time '18:00') at time zone (v.data->>'timeZone')) and (s.end_at is null or s.end_at>=coalesce(${nightEnd}::timestamptz,(${date}::date+time '12:00') at time zone (v.data->>'timeZone')))))
      ))) order by w.place_version_id,case w.data->>'type' when 'manual' then 0 when 'observed' then 1 else 2 end,w.known_at desc limit 64`;
  const confirmedStays=kind==='day'?await db`select s.id,s.place_version_id,s.start_at,s.end_at,v.data->>'timeZone' as time_zone from public.stays s join public.place_versions v on v.user_id=s.user_id and v.id=s.place_version_id where s.user_id=${userId} and s.confirmed and s.kind in ('day','both') and s.start_at<${date}::date+interval '2 days' and (s.end_at is null or s.end_at>${date}::date-interval '2 days')`:[];
  const sameWindow=(a:{startAt:string;endAt:string},b:{startAt:string;endAt:string})=>Date.parse(a.startAt)===Date.parse(b.startAt)&&Date.parse(a.endAt)===Date.parse(b.endAt);
  const candidates=weather.flatMap(row=>{
    const data=row.data as DayView['weather'];if(!data)return [];
    const zone=data.timeZone??zoneContext?.time_zone??'Europe/Oslo';
    if(data.type==='forecast'&&!data.dailySummary&&date<localDate(new Date(),zone))return [];
    if(kind!=='day'||!data.dailySummary)return [data];
    // Snapshots remain immutable. Read access revalidates every segment against
    // current owner-confirmed location evidence; changed windows need a refresh.
    const segments=data.dailySummary.segments.filter(segment=>{
      if(segment.stayId){const stay=confirmedStays.find(stay=>stay.id===segment.stayId&&stay.place_version_id===segment.placeVersionId);if(!stay)return false;
        const bounds=dayStayWeatherWindow(date,stay.time_zone,{startAt:iso(stay.start_at),endAt:stay.end_at?iso(stay.end_at):null});
        return !!bounds&&sameWindow(bounds,segment.timeWindow);
      }
      return (entry?.place_version_id??defaultVersion)===segment.placeVersionId&&sameWindow(localDayWindow(date,segment.timeZone??zone),segment.timeWindow);
    }).map(segment=>date<localDate(new Date(),segment.timeZone??data.dailySummary!.timeZone??zone)?{...segment,forecast:null}:segment).filter(segment=>{
      // A MET parent remains a forecast point in storage, but its independent
      // measured summary is useful after midnight. Do not keep empty forecasts.
      if(data.type!=='forecast')return true;
      return !!(segment.forecast&&(segment.forecast.sampleCount>0||segment.forecast.precipitationCoveredHours>0))||!!(segment.measured&&(segment.measured.sampleCount>0||segment.measured.precipitationCoveredHours>0));
    });
    if(!segments.length)return [];
    return [{...data,dailySummary:{...data.dailySummary,segments}}];
  });
  const weatherView=candidates.sort((a,b)=>({manual:0,observed:1,forecast:2}[a.type]-{manual:0,observed:1,forecast:2}[b.type])||Date.parse(b.fetchedAt??'')-Date.parse(a.fetchedAt??''))[0]??null;
  let moonZone=entry?.local_time_zone??zoneContext?.entry_time_zone??weatherView?.timeZone;
  if(!moonZone){
    const stays=await db`select s.start_at,s.end_at,v.data->>'timeZone' as time_zone from public.stays s join public.place_versions v on v.user_id=s.user_id and v.id=s.place_version_id where s.user_id=${userId} and s.confirmed and s.kind in (${kind},'both') and s.start_at<${date}::date+interval '2 days' and (s.end_at is null or s.end_at>${date}::date-interval '2 days') order by s.start_at desc,s.id`;
    const measured=nightStart&&nightEnd?{startAt:nightStart,endAt:nightEnd}:null;
    moonZone=stays.find(stay=>kind==='day'?dayStayWeatherWindow(date,stay.time_zone,{startAt:iso(stay.start_at),endAt:stay.end_at?iso(stay.end_at):null}):stayWeatherWindow(date,kind,stay.time_zone,{startAt:iso(stay.start_at),endAt:stay.end_at?iso(stay.end_at):null},measured))?.time_zone??zoneContext?.time_zone;
  }
  return {date,kind,entry:entry?entryView(entry):null,registrationContext:contextData.context,stays:contextData.stays,moon:moonZone?calculateMoon(date,moonZone):null,
    metrics:dayMetrics,
    sleep:chosenSleep,
    activities:selectCanonicalActivities(activities.map(r=>({...r.data,id:r.id,name:r.name,type:r.type,startAt:iso(r.start_at),durationSeconds:r.duration_seconds,distanceMeters:r.distance_meters,source:{...r.source,knownAt:iso(r.known_at)},...(r.source_provider==='garmin'?{workout:{templateId:r.workout_template_id??null,templateName:r.workout_template_name??null,archived:!!r.workout_archived_at,revision:Number(r.workout_revision??0),knownAt:r.workout_known_at?iso(r.workout_known_at):null,versionId:r.workout_version_id??undefined,versionNumber:r.workout_version_number==null?undefined:Number(r.workout_version_number),versionOrigin:r.workout_version_origin??undefined,executionId:r.workout_execution_id??undefined}}:{})}))),
    weather:weatherView,events:events.map(eventView),...(kind === "day" && !range ? { garminHrv } : {})};
}
export function eventView(r:Row):DayView["events"][number]{return {id:String(r.id),type:r.type as "illness",title:String(r.title),startDate:dateString(r.start_date),endDate:r.end_date?dateString(r.end_date):null,notes:String(r.notes),symptoms:(r.symptoms??[]) as never,factors:(r.factors??[]) as never,actions:(r.actions??[]) as never,revision:Number(r.revision??1),source:r.source as never,importConflict:Boolean(r.import_conflict)};}
export async function getConnections(userId:string){const rows=await getDb()`select * from private.connections where user_id=${userId}`;return rows.map(connectionView);}
type InsightPageOptions={limit?:number;cursor?:string};
type InsightCursor={date:string;version:number;id:string};
function insightPageOptions(options:InsightPageOptions){
  const limit=options.limit??20;
  if(!Number.isInteger(limit)||limit<1||limit>50)throw new HttpError(400,"INVALID_PAGE","Velg mellom 1 og 50 vurderinger.");
  let cursor:InsightCursor|null=null;
  if(options.cursor){try{if(options.cursor.length>256)throw new Error();const parsed=JSON.parse(Buffer.from(options.cursor,"base64url").toString("utf8"));if(!/^\d{4}-\d{2}-\d{2}$/.test(parsed.date)||new Date(parsed.date+"T12:00:00Z").toISOString().slice(0,10)!==parsed.date||!Number.isInteger(parsed.version)||parsed.version<1||!/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(parsed.id))throw new Error();cursor=parsed;}catch{throw new HttpError(400,"INVALID_CURSOR","Listen kunne ikke åpnes. Last inn på nytt.");}}
  return {limit,cursor};
}
function insightDetail(r:Row):Insight{return {...r.data as Insight,id:String(r.id),date:dateString(r.date),version:Number(r.version),superseded:Boolean(r.superseded),generatedAt:iso(r.known_at)};}
function insightListPage(rows:Row[],limit:number):InsightListPage{
  const page=rows.slice(0,limit);const last=page.at(-1);
  const insights:InsightListItem[]=page.map(r=>({id:String(r.id),date:dateString(r.date),title:String(r.title??""),text:String(r.text??""),category:r.category as Insight["category"],coverage:Number(r.coverage??0),generatedAt:iso(r.known_at),version:Number(r.version),superseded:Boolean(r.superseded),aiGenerated:Boolean(r.ai_generated)}));
  return {insights,nextCursor:rows.length>limit&&last?Buffer.from(JSON.stringify({date:dateString(last.date),version:Number(last.version),id:String(last.id)})).toString("base64url"):null};
}
export async function getInsights(userId:string,from:string,to:string,options:InsightPageOptions={}):Promise<InsightListPage>{return insightSummaries(userId,from,to,false,options);}
async function insightSummaries(userId:string,from:string,to:string,history:boolean,options:InsightPageOptions):Promise<InsightListPage>{
  const {limit,cursor}=insightPageOptions(options);const db=getDb();
  // Project bounded JSON scalar fields in SQL; never transfer snapshot inputs for a list.
  const rows=await db`select id,date,version,superseded,known_at,left(data->>'title',200) as title,left(data->>'text',1000) as text,data->>'category' as category,data->'coverage' as coverage,data->'aiGenerated' as ai_generated from public.insight_snapshots where user_id=${userId} and date between ${from} and ${to} and (${history} or not superseded) ${cursor?db`and (date,version,id)<(${cursor.date}::date,${cursor.version},${cursor.id}::uuid)`:db``} order by date desc,version desc,id desc limit ${limit+1}`;
  return insightListPage(rows,limit);
}
export async function getInsight(userId:string,id:string):Promise<Insight>{const [row]=await getDb()`select id,date,version,superseded,known_at,data - 'inputs' - 'contextInputs' as data from public.insight_snapshots where user_id=${userId} and id=${id}`;if(!row)throw new HttpError(404,"NOT_FOUND","Vurderingen finnes ikke.");return insightDetail(row);}
export async function getInsightVersions(userId:string,id:string,options:InsightPageOptions={}):Promise<InsightListPage>{const [row]=await getDb()`select date from public.insight_snapshots where user_id=${userId} and id=${id}`;if(!row)throw new HttpError(404,"NOT_FOUND","Vurderingen finnes ikke.");const date=dateString(row.date);return insightSummaries(userId,date,date,true,options);}

export async function getProfile(profile:UserProfile):Promise<ProfileView>{
  const db=getDb();
  const rows=await db`select * from public.clinical_records where user_id=${profile.userId} and kind in ('condition','regimen','lab','goal','preference') and (kind not in ('regimen','preference') or (kind='regimen' and subtype in ('medication','supplement')) or (kind='preference' and subtype in ('food','training'))) order by created_at,id`;
  // Only a privileged reconciliation receipt plus the persisted owned relation
  // proves that a legacy source was reviewed. Editable clinical JSON is ignored.
  const mappings=await db`select c.id,c.revision,c.data,c.import_conflict,c.source_provider,c.external_id,m.mapping,d.code as definition_code,d.label as definition_label,e.symptoms as event_symptoms from private.request_receipts r
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.result->'mappings')='array' then r.result->'mappings' else '[]'::jsonb end) as m(mapping)
    join public.clinical_records c on c.user_id=r.user_id and c.id::text=m.mapping->>'recordId'
    left join public.symptom_definitions d on d.user_id=r.user_id and d.id::text=m.mapping->>'definitionId'
    left join public.health_events e on e.user_id=r.user_id and e.id::text=m.mapping->>'eventId'
    where r.user_id=${profile.userId} and c.id=any(${rows.map(row=>row.id)}::uuid[]) and r.operation='symptom_reconcile'
      and ((m.mapping->>'kind'='symptom-definition' and d.id is not null) or (m.mapping->>'kind'='event-symptom' and e.id is not null))
    order by r.created_at,r.request_id`;
  const reviewed=new Map<string,NonNullable<ReturnType<typeof clinicalRecordView>['reviewedMapping']>>();
  for(const row of mappings){
    const mapping=row.mapping as {kind:string;definitionId?:string;eventId?:string;sourceRevision?:number;sourceDataHash?:string;sourceProvider?:string;sourceExternalId?:string;code?:string;label?:string};
    // An old receipt without a frozen proof, a changed source or an unresolved
    // new import proposal must remain visible for review.
    if(row.import_conflict||mapping.sourceRevision!==Number(row.revision)||mapping.sourceProvider!==row.source_provider||mapping.sourceExternalId!==row.external_id||mapping.sourceDataHash!==reconciliationDataHash(row.data))continue;
    if(mapping.kind==='symptom-definition'){
      if(mapping.code===row.definition_code&&mapping.label===row.definition_label)reviewed.set(String(row.id),{kind:'symptom-definition',definitionId:mapping.definitionId!});
    }else if(Array.isArray(row.event_symptoms)&&row.event_symptoms.some((symptom:unknown)=>symptom&&typeof symptom==='object'&&'code' in symptom&&symptom.code===mapping.code)){
      reviewed.set(String(row.id),{kind:'event-symptom',eventId:mapping.eventId!});
    }
  }
  for(const [id,mapping] of await getReviewedWorkoutMappings(profile.userId,rows as unknown as LegacyClinicalSource[]))reviewed.set(id,mapping);
  const group=(kind:string)=>rows.filter(row=>row.kind===kind).map(row=>({...clinicalRecordView(row),reviewedMapping:reviewed.get(String(row.id))}));
  return {profile,conditions:group('condition'),regimens:group('regimen'),labResults:group('lab'),labGroups:await listLabGroups(profile.userId),goals:group('goal'),preferences:group('preference'),archive:[]};
}
async function currentDailyInsight(userId:string,date:string) {
  const [current]=await getDb()`select id,date,version,superseded,known_at,data - 'inputs' - 'contextInputs' as data from public.insight_snapshots where user_id=${userId} and date=${date} and not superseded order by case data->>'category' when 'possible_relationship' then 0 when 'observation' then 1 else 2 end,version desc,id desc limit 1`;
  return current?insightDetail(current):null;
}
export async function getDayContext(userId:string,date:string):Promise<DayContextView> {
  assertCalendarDate(date);
  const [insight,connections,metrics]=await Promise.all([currentDailyInsight(userId,date),getConnections(userId),getDb()`select * from public.daily_metrics where user_id=${userId} and date=${date}`]);
  return {metrics:dayMetricViews(metrics),insight,connections};
}
export async function getDashboard(profile:UserProfile,date:string){const day=await getDay(profile.userId,date,"day");const insight=await currentDailyInsight(profile.userId,date);const jobs=await getDb()`select * from private.jobs where user_id=${profile.userId} order by created_at desc limit 10`;return {...day,profile,insight,recentEvents:day.events,connections:await getConnections(profile.userId),jobs:jobs.map(jobView)};}
