import "server-only";
import type { JobView,Stay } from "@/contracts";
import { getDb,type Transaction } from "./db";
import { enqueueJobTx,jobView } from "./queue";
import { assertTimeZone,HttpError } from "./validation";
import { invalidateAndScheduleInsightsTx } from './insight-refresh';
import { selectCanonicalSleep } from './source-selection';
import { stayWeatherWindow } from '../worker/weather-windows';

export const MAX_WEATHER_DATES=366;
const localDate=(instant:Date,timeZone:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(instant);
const timestamp=(value:unknown)=>new Date(value as string).toISOString();
const dateText=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
const addDays=(date:string,days:number)=>{const value=new Date(`${date}T00:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
export interface StayInput {placeId:string;startAt:string;endAt?:string|null;kind:'day'|'night'|'both';confirmed:boolean}

/** Calendar-date arithmetic deliberately avoids adding 24 hours across DST. */
export function stayWeatherDates(startAt:string,endAt:string,timeZone:string):string[]{
  assertTimeZone(timeZone);
  const start=new Date(startAt),end=new Date(endAt);
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw new HttpError(400,'INVALID_RANGE','Ugyldig tidsrom.');
  const first=Date.parse(`${localDate(start,timeZone)}T00:00:00Z`);
  const last=Date.parse(`${localDate(end,timeZone)}T00:00:00Z`);
  const count=(last-first)/86400000+1;
  if(count>MAX_WEATHER_DATES)throw new HttpError(400,'STAY_TOO_LONG','Et opphold kan dekke høyst 366 lokale datoer. Del et lengre opphold i kortere perioder.');
  return Array.from({length:count},(_,index)=>new Date(first+index*86400000).toISOString().slice(0,10));
}

function hasCoordinates(data:Record<string,unknown>){return typeof data.latitude==='number'&&Number.isFinite(data.latitude)&&data.latitude>=-90&&data.latitude<=90&&typeof data.longitude==='number'&&Number.isFinite(data.longitude)&&data.longitude>=-180&&data.longitude<=180;}
async function lockProfile(tx:Transaction,userId:string){
  const [profile]=await tx`select user_id,time_zone,is_demo,account_generation from public.profiles where user_id=${userId} for update`;
  if(!profile)throw new HttpError(404,'ACCOUNT_MISSING','Kontoen finnes ikke.');
  return profile;
}

async function enqueueDateTx(tx:Transaction,userId:string,date:string,timeZone:string,accountGeneration:number,now:Date):Promise<JobView>{
  const [pending]=await tx`select * from private.jobs where user_id=${userId} and kind='sync_weather' and status in ('queued','running') and account_generation=${accountGeneration} and (payload->>'date'=${date} or (payload->>'date' is null and ${date}=${localDate(now,timeZone)})) order by created_at limit 1`;
  if(pending)return jobView(pending);
  // No permanent per-date request ID: a completed no-data job must be retryable
  // when credentials, observations or confirmed historical coverage change.
  return enqueueJobTx(tx,userId,'sync_weather',{date,timeZone});
}

async function scheduleStayContextTx(tx:Transaction,userId:string,input:StayInput,timeZone:string,dates:string[],profileTimeZone:string,accountGeneration:number,now:Date){
  if(!input.confirmed||!input.endAt||!dates.length)return;
  const [entries,sessions]=await Promise.all([
    tx`select date,kind from public.daily_entries where user_id=${userId} and date between ${dates[0]}::date and ${dates.at(-1)!}::date and place_id is not null`,
    tx`select night_date,start_at,end_at,source,known_at from public.sleep_sessions where user_id=${userId} and night_date between ${dates[0]}::date and ${dates.at(-1)!}::date and known_at<=${now.toISOString()} and end_at<=${now.toISOString()}`
  ]);
  const kinds=input.kind==='both'?['day','night'] as const:[input.kind];
  const covered=dates.filter(date=>{
    const sleep=selectCanonicalSleep(sessions.filter(row=>dateText(row.night_date)===date).map(row=>({startAt:row.start_at?timestamp(row.start_at):null,endAt:row.end_at?timestamp(row.end_at):null,source:{...row.source,knownAt:timestamp(row.known_at)}})));
    const measured=sleep?.startAt&&sleep.endAt?{startAt:sleep.startAt,endAt:sleep.endAt}:null;
    return kinds.some(kind=>{
      if(entries.some(row=>dateText(row.date)===date&&row.kind===kind))return false;
      const bounds=stayWeatherWindow(date,kind,timeZone,{startAt:input.startAt,endAt:input.endAt??null},measured);
      return !!bounds&&Date.parse(bounds.window.endAt)<=now.getTime();
    });
  });
  if(!covered.length)return;
  const today=localDate(now,profileTimeZone);
  const candidates=await tx`select distinct date from (
    select date from public.daily_metrics where user_id=${userId}
    union select date from public.daily_entries where user_id=${userId}
    union select night_date as date from public.sleep_sessions where user_id=${userId}
    union select date from public.insight_snapshots where user_id=${userId}
  ) evidence where date between ${covered[0]}::date and least(${addDays(covered.at(-1)!,42)}::date,${today}::date) order by date limit ${MAX_WEATHER_DATES+42}`;
  let refreshedThrough='';
  for(const row of candidates){
    const date=dateText(row.date);
    const anchor=[...covered].reverse().find(coveredDate=>coveredDate<=date);
    if(!anchor||date>addDays(anchor,42))continue;
    if(date>refreshedThrough){await invalidateAndScheduleInsightsTx(tx,userId,anchor);refreshedThrough=addDays(anchor,42);}
    // Sleep-only evidence is not part of the shared helper's metric/entry scan.
    // Ensure that exact affected evidence date is queued without expanding the
    // invalidation interval beyond the confirmed stay's actual covered window.
    const [pending]=await tx`select id from private.jobs where user_id=${userId} and account_generation=${accountGeneration} and kind='insights' and payload->>'date'=${date} and (status='queued' or (status='running' and payload->>'insightChecked' is distinct from 'true')) limit 1`;
    if(!pending)await enqueueJobTx(tx,userId,'insights',{date});
  }
}

export async function createStayWithWeatherJobs(userId:string,input:StayInput,now=new Date()):Promise<Stay>{
  return await getDb().begin(async tx=>{
    const profile=await lockProfile(tx,userId);
    const [version]=await tx`select v.* from public.place_versions v join public.places p on p.user_id=v.user_id and p.id=v.place_id and p.version=v.version where v.user_id=${userId} and v.place_id=${input.placeId}`;
    if(!version)throw new HttpError(400,'INVALID_PLACE','Stedet finnes ikke.');
    const dates=input.endAt?stayWeatherDates(input.startAt,input.endAt,version.data.timeZone):[];
    const [stay]=await tx`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${userId},${input.placeId},${version.id},${input.startAt},${input.endAt??null},${input.kind},${input.confirmed}) returning id`;
    await scheduleStayContextTx(tx,userId,input,version.data.timeZone,dates,profile.time_zone,profile.account_generation,now);
    if(!profile.is_demo&&input.confirmed&&input.endAt&&Date.parse(input.endAt)<=now.getTime()&&hasCoordinates(version.data)){
      for(const date of dates)await enqueueDateTx(tx,userId,date,profile.time_zone,profile.account_generation,now);
    }
    return {id:stay.id,...input,placeVersionId:version.id,timeZone:version.data.timeZone,startAt:timestamp(input.startAt),endAt:input.endAt?timestamp(input.endAt):null};
  }) as Stay;
}

/** One current job plus at most 365 historical dates; all jobs remain ordinary
 * generation-checked durable work. Snapshot absence allows later credential retry.
 */
export async function enqueueWeatherSync(userId:string,now=new Date()):Promise<JobView>{
  return await getDb().begin(tx=>enqueueWeatherSyncTx(tx,userId,now)) as JobView;
}

export async function enqueueWeatherSyncTx(tx:Transaction,userId:string,now=new Date()):Promise<JobView>{
  const profile=await lockProfile(tx,userId);
  if(profile.is_demo)throw new HttpError(403,'DEMO_PROVIDER_BLOCKED','Demodata synkroniseres ikke med eksterne tjenester.');
  const currentDate=localDate(now,profile.time_zone);
  const current=await enqueueDateTx(tx,userId,currentDate,profile.time_zone,profile.account_generation,now);
  // Each stay contributes at most 366 dates and the result is capped before
  // application iteration. Filter fresh coverage before that cap so old gaps
  // are not starved by many recent, already-filled stays.
  const dates=await tx`
    with eligible as (
      select s.start_at,s.end_at,s.kind,v.id as place_version_id,v.data
      from public.stays s join public.place_versions v on v.user_id=s.user_id and v.id=s.place_version_id
      where s.user_id=${userId} and s.confirmed and s.end_at is not null and s.end_at<=${now.toISOString()}
        and case when jsonb_typeof(v.data->'latitude')='number' then (v.data->>'latitude')::numeric between -90 and 90 else false end
        and case when jsonb_typeof(v.data->'longitude')='number' then (v.data->>'longitude')::numeric between -180 and 180 else false end
    ), candidates as (
      select day::date as date,e.place_version_id,context.kind
      from eligible e cross join lateral generate_series(
        greatest((e.start_at at time zone (e.data->>'timeZone'))::date,(e.end_at at time zone (e.data->>'timeZone'))::date-${MAX_WEATHER_DATES-1}::integer),
        (e.end_at at time zone (e.data->>'timeZone'))::date,interval '1 day') as day
      cross join lateral unnest(case when e.kind='both' then array['day','night'] else array[e.kind] end) as context(kind)
    ) select distinct c.date::text as date from candidates c
      where c.date<>${currentDate}::date and not exists(
        select 1 from public.weather_snapshots w where w.user_id=${userId} and w.date=c.date
        and w.place_version_id=c.place_version_id and w.data->>'kind'=c.kind
        and w.data->>'type'='observed' and w.data->>'source'='frost'
        and w.known_at>=${new Date(now.getTime()-86400000).toISOString()}
      ) order by date desc limit ${MAX_WEATHER_DATES-1}`;
  for(const {date} of dates)await enqueueDateTx(tx,userId,date,profile.time_zone,profile.account_generation,now);
  return current;
}
