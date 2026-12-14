import { z } from "zod";
import { type CaptureItem, type EntryKind, type Insight } from "../contracts";
import { captureFactorSuggestions } from "../domain/factors";
import { buildInsights, snapshotInputHash } from "../domain/analysis";
import { fetchGarminActivities, fetchGarminDay, garminOvernightPulse, testGarminKey } from "../integrations/garmin";
import { explainInsights, extractCapture, transcribeAudio, type ProviderUsage } from "../integrations/openai";
import { fetchForecast, fetchHistoricalWeather, type ForecastResult, type WeatherSnapshot } from "../integrations/weather";
import { ProviderError, validDate, type NormalizedSyncResult, type RawRecord } from "../integrations/types";
import { reserveBudgetTx, settleBudgetTx } from "../server/budget";
import { applyCaptureItemsTx } from "../server/captures";
import type { Transaction } from "../server/db";
import { enqueueJobTx, withActiveJob, type ClaimedJob } from "../server/queue";
import { selectCanonicalSleep } from "../server/source-selection";
import { measureAudio } from "./audio";
import { persistGarminTx } from "./persistence";
import { callBudget, captureItems, dateOffset, garminWindow, localDate, localDayWindow, OPENAI_RATES, retryDelay, usageCost, type CallKind } from "./policy";
import { dayStayWeatherWindow,stayWeatherWindow,weatherTemporalCoverage,type TimeWindow } from "./weather-windows";
import { summarizeWeatherDay, type WeatherDailyLocation } from "../domain/weather-daily";
import { garminCursor,type GarminChain } from "./garmin-chain";
import { invalidateAndScheduleInsightsTx } from "../server/insight-refresh";
import { buildContextInsights } from "../domain/context-analysis";
import { readContextInputsTx } from "./context-inputs";

const uuid=z.string().uuid();
const dateText=(value:unknown)=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
const timeout=(signal:AbortSignal)=>AbortSignal.any([signal,AbortSignal.timeout(60_000)]);
async function profileTx(tx:Transaction,job:ClaimedJob,ai=false){
  const [profile]=await tx`select * from public.profiles where user_id=${job.userId}`;
  if(!profile)throw new Error("ACCOUNT_MISSING");
  if(profile.is_demo)throw new Error("DEMO_PROVIDER_BLOCKED");
  if(ai&&!profile.ai_consent)throw new Error("AI_CONSENT_REQUIRED");
  return profile;
}
async function aiCall<T extends {usage?:ProviderUsage|null}>(job:ClaimedJob,kind:CallKind,signal:AbortSignal,call:(options:{apiKey:string;signal:AbortSignal})=>Promise<T>,captureId?:string,audioSeconds?:number):Promise<T>{
  const apiKey=process.env.OPENAI_API_KEY;if(!apiKey)throw new Error("OPENAI_UNAVAILABLE");
  const reserved=callBudget(kind);
  const reservation=await withActiveJob(job,async tx=>{await profileTx(tx,job,true);return reserveBudgetTx(tx,job.userId,crypto.randomUUID(),reserved);});
  let actual=reserved;let usage:ProviderUsage|null=null;
  try { const result=await call({apiKey,signal:timeout(signal)});usage=result.usage??null;actual=usageCost(usage,kind,OPENAI_RATES,reserved,audioSeconds);return result; }
  finally {
    await withActiveJob(job,async tx=>{
      await settleBudgetTx(tx,job.userId,String(reservation),actual);
      // Usage metadata only: no prompt, transcript, response body, API key or audio.
      await tx`insert into public.ai_runs(user_id,capture_id,data) values(${job.userId},${captureId??null},${tx.json({kind,reservationId:String(reservation),reservedUsd:reserved,actualUsd:actual,requestId:usage?.requestId??null,model:usage?.model??(kind==="transcription"?"gpt-transcribe":"gpt-5.6-terra"),inputTokens:usage?.inputTokens??null,outputTokens:usage?.outputTokens??null,audioSeconds:usage?.audioSeconds??audioSeconds??null})})`;
    });
  }
}

async function capture(job:ClaimedJob,signal:AbortSignal){
  const captureId=uuid.parse(job.payload.captureId);
  const state=await withActiveJob(job,async tx=>{
    const profile=await profileTx(tx,job,true);
    const [row]=await tx`select * from public.captures where user_id=${job.userId} and id=${captureId} for update`;
    if(!row)throw Object.assign(new Error("Capture deleted"),{code:"JOB_CANCELLED"});
    if(["saved","needs_clarification","undone"].includes(row.status))return null;
    const [audio]=await tx`select bytes,mime_type,expires_at from private.capture_audio where user_id=${job.userId} and capture_id=${captureId}`;
    if(audio && new Date(audio.expires_at).getTime()<=Date.now()){
      await tx`delete from private.capture_audio where user_id=${job.userId} and capture_id=${captureId}`;
      await tx`update public.captures set status='failed',error='Lydopptaket er utløpt. Ta opp på nytt.',updated_at=now() where user_id=${job.userId} and id=${captureId}`;
      return null;
    }
    await tx`update public.captures set status=${row.transcript?"extracting":"transcribing"},error=null,updated_at=now() where user_id=${job.userId} and id=${captureId}`;
    return {row,audio,profile};
  });
  if(!state)return;
  let text:string=state.row.transcript??"";
  if(!text){
    if(!state.audio)throw new Error("AUDIO_MISSING");
    const seconds=await measureAudio(state.audio.bytes,state.audio.mime_type,signal);
    const transcription=await aiCall(job,"transcription",signal,options=>transcribeAudio({audio:new Blob([new Uint8Array(state.audio.bytes)],{type:state.audio.mime_type}),durationSeconds:seconds,completed:true},options),captureId,seconds);
    text=transcription.text;
    await withActiveJob(job,async tx=>{
      await profileTx(tx,job,true);
      await tx`update public.captures set transcript=${text},status='extracting',updated_at=now() where user_id=${job.userId} and id=${captureId} and status='transcribing'`;
      await tx`delete from private.capture_audio where user_id=${job.userId} and capture_id=${captureId}`;
    });
  }
  const context={selectedDate:dateText(state.row.date),kind:state.row.kind as EntryKind,recordedAt:new Date(state.row.created_at).toISOString(),timeZone:(state.row.context_time_zone??state.profile.time_zone) as string,allowedFactors:captureFactorSuggestions(state.row.kind as EntryKind,text).map(({code,label})=>({code,label}))};
  if(Buffer.byteLength(JSON.stringify({text,context}),"utf8")>90_000)throw new Error("OPENAI_INPUT_TOO_LARGE");
  const extraction=await aiCall(job,"extraction",signal,options=>extractCapture(text,context,options),captureId);
  await withActiveJob(job,async tx=>{
    const profile=await profileTx(tx,job,true);
    const [current]=await tx`select * from public.captures where user_id=${job.userId} and id=${captureId} for update`;
    if(!current || !["queued","transcribing","extracting"].includes(current.status))throw Object.assign(new Error("Capture changed"),{code:"JOB_CANCELLED"});
    const [entry]=await tx`select revision from public.daily_entries where user_id=${job.userId} and date=${context.selectedDate} and kind=${context.kind}`;
    const unchanged=(entry?.revision??0)===current.base_revision;
    const items=captureItems(extraction.items,context.selectedDate,context.kind,current.mode!=="draft"&&Boolean(profile.auto_log)&&unchanged);
    // The resolver must see draft items first, then atomically apply the selected saved states.
    for(const item of items)await tx`insert into public.capture_items(id,user_id,capture_id,data) values(${item.id},${job.userId},${captureId},${tx.json({...item,status:"draft"} as never)})`;
    if(!items.length){
      const fallback:CaptureItem={id:crypto.randomUUID(),type:"note",date:context.selectedDate,kind:context.kind,label:"Kontroller teksten",value:text,status:"draft",clarification:"Teksten kunne ikke tolkes sikkert. Kontroller og lagre selv."};
      await tx`insert into public.capture_items(id,user_id,capture_id,data) values(${fallback.id},${job.userId},${captureId},${tx.json(fallback as never)})`;
      items.push(fallback);
    }
    await applyCaptureItemsTx(tx,job.userId,captureId,items,job.id,{worker:true});
    await tx`delete from private.capture_audio where user_id=${job.userId} and capture_id=${captureId}`;
  });
}

async function supplementGarminSleepPulse(tx: Transaction, userId: string, date: string, result: NormalizedSyncResult) {
  const sleep = result.rawRecords.find(raw => raw.kind === "sleep");
  if (!sleep || result.metrics.some(metric => metric.code === "heart_rate_overnight_average")) return;

  const charts = result.rawRecords.filter(raw => raw.kind === "heart_rate");
  const missingIds = [dateOffset(date, -1), date]
    .map(chartDate => `heart_rate:${chartDate}`)
    .filter(id => !charts.some(raw => raw.externalId === id));
  const stored = await tx`select external_id, data from public.raw_records
    where user_id=${userId} and source_provider='garmin' and external_id=any(${missingIds}::text[])`;
  for (const row of stored) {
    const { kind, localDate, payload } = row.data as Pick<RawRecord, "kind" | "localDate" | "payload">;
    charts.push({ kind, externalId: row.external_id, localDate, payload });
  }
  const calculated = garminOvernightPulse(sleep, charts, new Date().toISOString());
  if (calculated) result.metrics.push(calculated);
}

async function garmin(job:ClaimedJob,signal:AbortSignal){
  if(job.provider!=="garmin" || job.connectionGeneration===null)throw new Error("CONNECTION_JOB_REQUIRED");
  const state=await withActiveJob(job,async tx=>{
    const profile=await profileTx(tx,job);
    const [connection]=await tx`select c.*,s.decrypted_secret from private.connections c join vault.decrypted_secrets s on s.id=c.vault_secret_id where c.user_id=${job.userId} and c.provider='garmin' and c.status='connected'`;
    if(!connection?.decrypted_secret)throw new Error("GARMIN_KEY_MISSING");
    const chainId=job.payload.chainId===undefined?job.id:uuid.parse(job.payload.chainId);
    const operation=`garmin-chain:${chainId}`;
    const [receipt]=await tx`select operation,result from private.request_receipts where user_id=${job.userId} and request_id=${chainId}`;
    let chain:GarminChain;
    if(receipt){
      if(receipt.operation!==operation)throw new Error("INVALID_SYNC_CHAIN");
      chain=receipt.result as GarminChain;
    }else{
      if(chainId!==job.id)throw new Error("INVALID_SYNC_CHAIN");
      const [origin]=await tx`select created_at from private.jobs where user_id=${job.userId} and id=${job.id}`;
      const anchorAt=new Date(origin.created_at).toISOString(),anchorDate=localDate(new Date(anchorAt),profile.time_zone);
      chain={anchorAt,anchorDate,timeZone:profile.time_zone,...garminWindow(anchorDate,Boolean(connection.last_synced_at)),accountGeneration:job.accountGeneration,connectionGeneration:job.connectionGeneration!};
      garminCursor(chain,job.payload);
      await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${job.userId},${chainId},${operation},${tx.json(chain as never)})`;
    }
    if(chain.accountGeneration!==job.accountGeneration||chain.connectionGeneration!==job.connectionGeneration)throw new Error("INVALID_SYNC_CHAIN");
    return {profile,connection,chainId,chain,cursor:garminCursor(chain,job.payload)};
  });
  const options={signal:timeout(signal)};
  const token=await testGarminKey(state.connection.decrypted_secret,options);
  const {from,through}=state.chain;
  if(state.cursor.phase==="days"){
    const date=state.cursor.date;
    const result=await fetchGarminDay(token.accessToken,date,{signal:timeout(signal)});
    await withActiveJob(job,async tx=>{
      await profileTx(tx,job);
      await supplementGarminSleepPulse(tx,job.userId,date,result);
      await persistGarminTx(tx,job.userId,result,state.chain.timeZone);
      const nextDate=dateOffset(date,1);
      await enqueueJobTx(tx,job.userId,"sync_garmin",nextDate<=through?{chainId:state.chainId,from,through,nextDate,phase:"days"}:{chainId:state.chainId,from,through,phase:"activities",start:0},job.id,"garmin");
    });
  }else{
    const start=state.cursor.start;
    const result=await fetchGarminActivities(token.accessToken,{startDate:from,endDate:through,start,limit:99},{signal:timeout(signal)});
    await withActiveJob(job,async tx=>{
      await profileTx(tx,job);await persistGarminTx(tx,job.userId,result,state.chain.timeZone);
      if(result.cursor){
        const next:Record<string,unknown>={chainId:state.chainId,from,through,phase:"activities",...result.cursor as object};garminCursor(state.chain,next);
        if(next.start!==start+99)throw new Error("INVALID_SYNC_CURSOR");
        await enqueueJobTx(tx,job.userId,"sync_garmin",next,job.id,"garmin");
      }
      else await tx`update private.connections set last_synced_at=now(),expires_at=${token.expiresAt},error=null,updated_at=now() where user_id=${job.userId} and provider='garmin' and generation=${job.connectionGeneration}`;
    });
  }
}

async function insightInputsTx(tx:Transaction,job:ClaimedJob,date:string,at:string){
  const inputs=await readContextInputsTx(tx,job.userId,date,at);
  const hash=snapshotInputHash(["lifehint-analysis-v2",inputs.profile.time_zone,...inputs.selected,...inputs.contexts]);
  return {...inputs,hash};
}
async function insights(job:ClaimedJob,signal:AbortSignal){
  const at=new Date().toISOString();
  const state=await withActiveJob(job,async tx=>{
    const [profile]=await tx`select time_zone from public.profiles where user_id=${job.userId}`;
    const date=validDate(typeof job.payload.date==="string"?job.payload.date:localDate(new Date(),profile.time_zone));
    const inputs=await insightInputsTx(tx,job,date,at);
    const [cached]=await tx`select id from public.insight_snapshots where user_id=${job.userId} and date=${date} and input_version=${inputs.hash} and not superseded limit 1`;
    await tx`update private.jobs set payload=payload||${tx.json({date,insightChecked:Boolean(cached)})}::jsonb where user_id=${job.userId} and id=${job.id}`;
    return {date,...inputs,cached:Boolean(cached)};
  });
  if(state.cached)return;
  const deterministic=()=>[...buildInsights(state.selected,state.date,at,state.profile.time_zone),...buildContextInsights(state.selected,state.contexts,state.date,at,state.profile.time_zone)];
  let computed=deterministic();
  if(computed.length&&!state.profile.is_demo&&state.profile.ai_consent&&process.env.OPENAI_API_KEY){
    const bounded=computed.slice(0,10);
    if(Buffer.byteLength(JSON.stringify(bounded),"utf8")<=90_000){
      try {
        const explanation=await aiCall(job,"explanation",signal,options=>explainInsights(bounded,options));
        if(explanation.aiGenerated)computed=computed.map((item,index)=>index===0?{...item,text:explanation.text,sourceRefs:explanation.sourceRefs,aiGenerated:true}:item);
      } catch(error){if(error instanceof Error && "code" in error && error.code==="JOB_CANCELLED")throw error; /* Deterministic evidence remains usable without AI. */}
    }
  }
  await withActiveJob(job,async tx=>{
    const current=await insightInputsTx(tx,job,state.date,new Date().toISOString());
    await tx`update private.jobs set payload=payload||'{"insightChecked":true}'::jsonb where user_id=${job.userId} and id=${job.id}`;
    if(current.hash!==state.hash){await enqueueJobTx(tx,job.userId,"insights",{date:state.date},job.id);return;}
    if(current.profile.time_zone!==state.profile.time_zone)return;
    if(!current.profile.ai_consent)computed=deterministic();
    const [cached]=await tx`select id from public.insight_snapshots where user_id=${job.userId} and date=${state.date} and input_version=${state.hash} and not superseded limit 1`;
    if(cached)return;
    const [version]=await tx`select coalesce(max(version),0)::int+1 as next from public.insight_snapshots where user_id=${job.userId} and date=${state.date}`;
    await tx`update public.insight_snapshots set superseded=true where user_id=${job.userId} and date=${state.date}`;
    for(const item of computed){
      const id=crypto.randomUUID();const data:Insight={...item,id,version:version.next};
      await tx`insert into public.insight_snapshots(id,user_id,date,data,input_version,version,known_at) values(${id},${job.userId},${state.date},${tx.json({...data,sourceHash:state.hash,algorithmVersion:2,timeZone:state.profile.time_zone,inputs:state.selected,contextInputs:state.contexts} as never)},${state.hash},${version.next},${at})`;
    }
  });
}

interface WeatherLocation { id:string; stayId?:string; data:{latitude:number;longitude:number;timeZone:string;name?:string}; kind:EntryKind;entryIds:string[];startAt:string;endAt:string;windowSource:"explicit_entry"|"confirmed_stay"|"default_place";sleepWindow:TimeWindow|null }
async function weather(job:ClaimedJob,signal:AbortSignal){
  const locations=await withActiveJob(job,async tx=>{
    const profile=await profileTx(tx,job);
    const date=validDate(typeof job.payload.date==="string"?job.payload.date:localDate(new Date(),profile.time_zone));
    const kinds:EntryKind[]=job.payload.kind==="day"||job.payload.kind==="night"?[job.payload.kind]:["day","night"];
    // Freeze explicit versions. A current place is never substituted for an unknown historical version.
    const entries=await tx`select e.id,e.kind,e.place_id,e.place_version_id,v.data from public.daily_entries e left join public.place_versions v on v.user_id=e.user_id and v.id=e.place_version_id where e.user_id=${job.userId} and e.date=${date}`;
    const stays=await tx`select s.*,v.data from public.stays s join public.place_versions v on v.user_id=s.user_id and v.id=s.place_version_id where s.user_id=${job.userId} and s.confirmed and (s.start_at at time zone (v.data->>'timeZone'))::date<=${date} and (s.end_at is null or (s.end_at at time zone (v.data->>'timeZone'))::date>=${dateOffset(date,-1)})`;
    const sessions=await tx`select * from public.sleep_sessions where user_id=${job.userId} and night_date=${date}`;
    const chosenSleep=selectCanonicalSleep(sessions.map(row=>({startAt:row.start_at?new Date(row.start_at).toISOString():null,endAt:row.end_at?new Date(row.end_at).toISOString():null,source:{...row.source,knownAt:new Date(row.known_at).toISOString()}})));
    const sleepWindow=chosenSleep?.startAt&&chosenSleep.endAt?{startAt:chosenSleep.startAt,endAt:chosenSleep.endAt}:null;
    const result:WeatherLocation[]=[];
    for(const entry of entries){
      // An entry confirms date/location but no precise historical time window. Forecast only for today.
      if(!entry.data||!kinds.includes(entry.kind)||date!==localDate(new Date(),entry.data.timeZone))continue;
      result.push({id:entry.place_version_id,data:entry.data,kind:entry.kind,entryIds:[entry.id],...localDayWindow(date,entry.data.timeZone),windowSource:"explicit_entry",sleepWindow:null});
    }
    for(const stay of stays){
      if(!stay.end_at && date!==localDate(new Date(),stay.data.timeZone))continue;
      for(const kind of kinds){
        if(stay.kind!=="both"&&stay.kind!==kind)continue;
        const explicit=entries.find(entry=>entry.kind===kind&&entry.place_id);
        if(kind!=="day"&&explicit&&explicit.place_version_id!==stay.place_version_id)continue;
        const stayBounds={startAt:new Date(stay.start_at).toISOString(),endAt:stay.end_at?new Date(stay.end_at).toISOString():null};
        const dayBounds=kind==="day"?dayStayWeatherWindow(date,stay.data.timeZone,stayBounds):null;
        const bounds=kind==="day"?(dayBounds?{window:dayBounds,sleepWindow:null}:null):stayWeatherWindow(date,kind,stay.data.timeZone,stayBounds,sleepWindow);
        if(bounds)result.push({id:stay.place_version_id,stayId:stay.id,data:stay.data,kind,entryIds:explicit&&explicit.place_version_id===stay.place_version_id?[explicit.id]:[],...bounds.window,windowSource:"confirmed_stay",sleepWindow:bounds.sleepWindow});
      }
    }
    // A default is a forecast preference for today, never evidence of a past stay.
    // Even an explicit unknown entry blocks the fallback for its own period.
    const missing=kinds.filter(kind=>!entries.some(entry=>entry.kind===kind)&&!result.some(location=>location.kind===kind));
    if(missing.length&&profile.default_place_id&&date===localDate(new Date(),profile.time_zone)){
      const [place]=await tx`select v.id,v.data from public.places p join public.place_versions v on v.user_id=p.user_id and v.place_id=p.id and v.version=p.version where p.user_id=${job.userId} and p.id=${profile.default_place_id} and not p.archived`;
      if(place&&date===localDate(new Date(),place.data.timeZone)){
        for(const kind of missing)result.push({id:place.id,data:place.data,kind,entryIds:[],...localDayWindow(date,place.data.timeZone),windowSource:"default_place",sleepWindow:null});
      }
    }
    return {date,locations:result.filter(location=>location.windowSource!=="explicit_entry"||!result.some(other=>other.windowSource==="confirmed_stay"&&other.kind===location.kind&&other.id===location.id)).slice(0,8)};
  });
  // Freeze a complete-hour split for the whole job; repeated retrieval of unchanged
  // provider data within the hour does not manufacture another derived version.
  const summaryNow=new Date(Math.floor(Date.now()/3600000)*3600000).toISOString();
  const forecasts=new Map<string,ForecastResult>();
  const prepared: {location:WeatherLocation;point:WeatherSnapshot;raw:unknown;isHistorical:boolean;temporalCoverage:number;snapshots:WeatherSnapshot[]}[]=[];
  for(const location of locations.locations){
    if(typeof location.data.latitude!=="number" || typeof location.data.longitude!=="number")continue;
    const coords={latitude:location.data.latitude,longitude:location.data.longitude};
    const isHistorical=locations.date<localDate(new Date(),location.data.timeZone)||(location.windowSource==="confirmed_stay"&&Date.parse(location.endAt)<=Date.now());
    if(isHistorical&&location.windowSource==="default_place")continue;
    let snapshots:WeatherSnapshot[];let raw:unknown;
    if(isHistorical){
      if(!process.env.FROST_CLIENT_ID)continue;
      const endAt=new Date(Math.min(Date.parse(location.endAt),Date.now())).toISOString();
      const startAt=new Date(Math.max(Date.parse(location.startAt),Date.parse(endAt)-31*86400000)).toISOString();
      if(startAt>=endAt)continue;
      const result=await fetchHistoricalWeather(coords,{startAt,endAt,timeZone:location.data.timeZone,includePrecipitationEnd:location.kind==="day"},process.env.FROST_CLIENT_ID,{signal:timeout(signal)});
      snapshots=result.snapshots;raw={raw:result.raw,stations:result.stations,availability:result.availability,attribution:result.attribution};
    }else{
      let cache=forecasts.get(location.id);
      if(!cache){
        const old=await withActiveJob(job,async tx=>{await profileTx(tx,job);const [row]=await tx`select data from public.raw_records where user_id=${job.userId} and source_provider='met' and external_id=${`forecast:${location.id}`} limit 1`;return row?.data as ForecastResult|undefined;});
        cache=await fetchForecast(coords,{signal:timeout(signal),timeZone:location.data.timeZone,cached:old});
        forecasts.set(location.id,cache);
      }
      snapshots=cache.snapshots;raw=cache;
      if(location.kind==="day"&&process.env.FROST_CLIENT_ID&&location.startAt<summaryNow){
        const observed=await fetchHistoricalWeather(coords,{startAt:location.startAt,endAt:new Date(Math.min(Date.parse(location.endAt),Date.parse(summaryNow))).toISOString(),timeZone:location.data.timeZone,includePrecipitationEnd:true},process.env.FROST_CLIENT_ID,{signal:timeout(signal)});
        snapshots=[...snapshots,...observed.snapshots];
        // Keep the reusable MET cache shape intact, with observed evidence alongside it.
        raw={...cache,observed:{raw:observed.raw,stations:observed.stations,availability:observed.availability}};
      }
    }
    // One displayed observation, not an invented daily mean. Complete station/time coverage is retained.
    const midpoint=(Date.parse(location.startAt)+Date.parse(location.endAt))/2;
    const points=snapshots.filter(s=>isHistorical?Date.parse(s.observedAt)>=Date.parse(location.startAt)&&Date.parse(s.observedAt)<Date.parse(location.endAt):s.type==="forecast"&&s.date===locations.date).sort((a,b)=>Math.abs(Date.parse(a.observedAt)-midpoint)-Math.abs(Date.parse(b.observedAt)-midpoint));
    if(!points.length)continue;
    const temporalCoverage=weatherTemporalCoverage(points,location);
    const point={...points[0],date:locations.date,timeZone:location.data.timeZone,observedLocalDate:points[0].date,kind:location.kind,coverage:points[0].coverage*temporalCoverage,temporalCoverage,observedPoints:new Set(points.map(point=>point.observedAt)).size,placeName:location.data.name??"Valgt sted"};
    prepared.push({location,point,raw,isHistorical,temporalCoverage,snapshots});
  }
  for(const {location,point,raw,isHistorical,temporalCoverage} of prepared){
    const summaryLocations:WeatherDailyLocation[]=prepared.filter(item=>item.location.kind==="day").map(item=>({placeVersionId:item.location.id,stayId:item.location.stayId,timeZone:item.location.data.timeZone,placeName:item.location.data.name??"Valgt sted",startAt:item.location.startAt,endAt:item.location.endAt,points:item.snapshots}));
    const dailySummary=location.kind==="day"?summarizeWeatherDay({date:locations.date,timeZone:location.data.timeZone,now:summaryNow,locations:summaryLocations}):undefined;
    const hash=snapshotInputHash([location.id,location.kind,location.startAt,location.endAt,location.sleepWindow,location.windowSource,point.type,point.observedAt,point.temperature,point.cloudCover,point.precipitation,point.windSpeed,point.airPressure,point.stationId,temporalCoverage,dailySummary??null]);
    await withActiveJob(job,async tx=>{
      await profileTx(tx,job);
      const provider=isHistorical?"frost":"met";
      await tx`insert into public.raw_records(user_id,source_provider,external_id,data,observed_at) values(${job.userId},${provider},${isHistorical?`observed:${location.id}:${locations.date}:${location.kind}`:`forecast:${location.id}`},${tx.json(raw as never)},${point.observedAt}) on conflict(user_id,source_provider,external_id) do update set data=excluded.data,observed_at=excluded.observed_at,updated_at=now()`;
      const [old]=await tx`select id from public.weather_snapshots where user_id=${job.userId} and date=${locations.date} and place_version_id=${location.id} and input_version=${hash}`;
      const [snapshot]=old?[old]:await tx`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version) values(${job.userId},${locations.date},${location.id},${tx.json({...point,...(dailySummary?{dailySummary}:{}),attribution:"Meteorologisk institutt (MET Norway), CC BY 4.0",timeWindow:{startAt:location.startAt,endAt:location.endAt},windowSource:location.windowSource,sleepWindow:location.sleepWindow} as never)},${hash}) returning id`;
      if(!old)await invalidateAndScheduleInsightsTx(tx,job.userId,locations.date);
      for(const entryId of location.entryIds)await tx`insert into public.weather_links(user_id,entry_id,weather_snapshot_id) select ${job.userId},${entryId},${snapshot.id} where not exists(select 1 from public.weather_links where user_id=${job.userId} and entry_id=${entryId} and weather_snapshot_id=${snapshot.id})`;
    });
  }
}

export async function handleJob(job:ClaimedJob,signal:AbortSignal):Promise<void>{
  try {
    if(job.kind==="cleanup"){
      await withActiveJob(job,async tx=>{await tx`delete from private.capture_audio where user_id=${job.userId} and expires_at<=now()`;});return;
    }
    if(job.kind==="capture")return await capture(job,signal);
    if(job.kind==="sync_garmin")return await garmin(job,signal);
    if(job.kind==="sync_weather")return await weather(job,signal);
    if(job.kind==="insights")return await insights(job,signal);
    throw new Error("UNKNOWN_JOB_KIND");
  } catch(error){
    if(job.kind==="capture" && !signal.aborted && retryDelay(error,job.attempts)===undefined){
      await withActiveJob(job,async tx=>{
        const captureId=uuid.parse(job.payload.captureId);
        await tx`delete from private.capture_audio where user_id=${job.userId} and capture_id=${captureId}`;
        await tx`update public.captures set status='failed',error='Opplysningene kunne ikke behandles. Sjekk KI-innstillingene under Meg og prøv igjen.',updated_at=now() where user_id=${job.userId} and id=${captureId} and status in ('queued','transcribing','extracting')`;
      });
    }
    if(job.kind==="sync_garmin" && error instanceof ProviderError && [401,403].includes(error.status))await withActiveJob(job,async tx=>{await tx`update private.connections set error='Garmin avviste tilkoblingen. Koble til på nytt.',updated_at=now() where user_id=${job.userId} and provider='garmin' and generation=${job.connectionGeneration}`;});
    throw error;
  }
}
