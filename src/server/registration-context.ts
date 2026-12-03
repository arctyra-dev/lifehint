import "server-only";
import type { EntryKind, RegistrationContext, Stay, TimeZoneSource } from "@/contracts";
import { getDb, type Transaction } from "./db";
import { dayStayWeatherWindow,stayWeatherWindow } from "../worker/weather-windows";
import { selectCanonicalSleep } from "./source-selection";
import { HttpError,assertCalendarDate } from "./validation";
type Sql=ReturnType<typeof getDb>|Transaction;
const iso=(value:unknown)=>new Date(value as string).toISOString();
export async function registrationContext(sql:Sql,userId:string,date:string,kind:EntryKind):Promise<{context:RegistrationContext;stays:Stay[]}> {
  assertCalendarDate(date);
  const [profile]=await sql`select time_zone,default_place_id from public.profiles where user_id=${userId}`;
  if(!profile)throw new HttpError(404,"ACCOUNT_MISSING","Kontoen finnes ikke.");
  const [entry]=await sql`select place_id,place_version_id,local_time_zone,time_zone_source from public.daily_entries where user_id=${userId} and date=${date} and kind=${kind}`;
  const rows=await sql`select s.*,v.data from public.stays s join public.place_versions v on v.user_id=s.user_id and v.id=s.place_version_id and v.place_id=s.place_id where s.user_id=${userId} and s.confirmed and s.kind in (${kind},'both') and s.start_at<${date}::date+interval '2 days' and (s.end_at is null or s.end_at>${date}::date-interval '2 days') order by s.start_at,s.id`;
  const sessions=kind==="night"?await sql`select * from public.sleep_sessions where user_id=${userId} and night_date=${date}`:[];
  const sleep=selectCanonicalSleep(sessions.map(r=>({startAt:r.start_at?iso(r.start_at):null,endAt:r.end_at?iso(r.end_at):null,source:{...r.source,knownAt:iso(r.known_at)}})));
  const measured=sleep?.startAt&&sleep.endAt?{startAt:sleep.startAt,endAt:sleep.endAt}:null;
  const relevant=rows.filter(r=>kind==="day"?dayStayWeatherWindow(date,r.data.timeZone,{startAt:iso(r.start_at),endAt:r.end_at?iso(r.end_at):null}):stayWeatherWindow(date,kind,r.data.timeZone,{startAt:iso(r.start_at),endAt:r.end_at?iso(r.end_at):null},measured));
  const stays:Stay[]=relevant.map(r=>({id:r.id,placeId:r.place_id,placeVersionId:r.place_version_id,placeName:r.data.name,timeZone:r.data.timeZone,startAt:iso(r.start_at),endAt:r.end_at?iso(r.end_at):null,kind:r.kind,confirmed:true}));
  const base:RegistrationContext={placeId:null,placeVersionId:null,timeZone:profile.time_zone,timeZoneSource:"profile",source:"unknown"};
  if(entry)return {context:{placeId:entry.place_id,placeVersionId:entry.place_version_id,timeZone:entry.local_time_zone,timeZoneSource:entry.time_zone_source,source:"entry"},stays};
  const versions=new Map(relevant.map(r=>[r.place_version_id,r]));
  if(versions.size>1)return {context:{...base,source:"ambiguous"},stays};
  const stay=[...versions.values()][0];
  if(stay)return {context:{placeId:stay.place_id,placeVersionId:stay.place_version_id,timeZone:stay.data.timeZone,timeZoneSource:"place",source:"stay"},stays};
  if(profile.default_place_id){
    const [place]=await sql`select p.id,v.id as version_id,v.data from public.places p join public.place_versions v on v.user_id=p.user_id and v.place_id=p.id and v.version=p.version where p.user_id=${userId} and p.id=${profile.default_place_id} and not p.archived`;
    if(place)return {context:{placeId:place.id,placeVersionId:place.version_id,timeZone:place.data.timeZone,timeZoneSource:"place",source:"default"},stays};
  }
  return {context:base,stays};
}

/** Resolve submitted ownership/version, never a submitted timezone string. */
export async function entryPlaceContext(sql:Sql,userId:string,placeId:string|null,versionId?:string|null,existing?:Record<string,unknown>,allowArchived=false):Promise<{placeVersionId:string|null;timeZone:string;timeZoneSource:TimeZoneSource}> {
  if(!placeId){
    if(versionId)throw new HttpError(400,"INVALID_PLACE_VERSION","Velg stedet som tilhører stedsversjonen.");
    const [profile]=await sql`select time_zone from public.profiles where user_id=${userId}`;
    return {placeVersionId:null,timeZone:existing?.local_time_zone as string??profile.time_zone,timeZoneSource:existing?.time_zone_source as TimeZoneSource??"profile"};
  }
  const wantedVersion=versionId??(existing?.place_id===placeId?existing.place_version_id as string|null:null);
  const [place]=await sql`select p.*,v.id as version_id,v.data from public.places p join public.place_versions v on v.user_id=p.user_id and v.place_id=p.id where p.user_id=${userId} and p.id=${placeId} and (${wantedVersion}::uuid is not null and v.id=${wantedVersion}::uuid or ${wantedVersion}::uuid is null and v.version=p.version)`;
  if(!place)throw new HttpError(400,"INVALID_PLACE","Stedet eller stedsversjonen finnes ikke.");
  if(place.archived&&existing?.place_id!==placeId&&!allowArchived)throw new HttpError(400,"INVALID_PLACE","Velg et aktivt sted.");
  return {placeVersionId:place.version_id,timeZone:existing?.place_id===placeId&&existing?.place_version_id===place.version_id?existing.local_time_zone as string:place.data.timeZone,timeZoneSource:"place"};
}
