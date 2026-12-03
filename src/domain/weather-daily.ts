import type { WeatherDailyPeriod, WeatherDailySummary } from '../contracts';
import type { WeatherSnapshot } from '../integrations/weather';
import { localDayWindow } from '../worker/policy';
import { weatherTemporalCoverage } from '../worker/weather-windows';
export interface WeatherDailyLocation {placeVersionId:string;placeName:string;stayId?:string;timeZone?:string;startAt?:string;endAt?:string;points:readonly WeatherSnapshot[]}
export interface WeatherDailyInput {date:string;timeZone:string;now:string;locations:readonly WeatherDailyLocation[]}
const hour=3600000;
const finite=(v:number|null|undefined):v is number=>typeof v==='number'&&Number.isFinite(v);
/** Deduplicate station samples by instant, preferring the first station (provider nearest order).
 * Missing fields can be filled by another station at the same instant, never summed twice. */
function samples(points:readonly WeatherSnapshot[]):WeatherSnapshot[]{
 const byTime=new Map<number,WeatherSnapshot>();
 for(const point of points){const key=Date.parse(point.observedAt);if(!Number.isFinite(key))continue;const old=byTime.get(key);if(!old){byTime.set(key,{...point});continue;}for(const field of ['temperature','cloudCover','windSpeed','airPressure','precipitation'] as const)if(!finite(old[field])&&finite(point[field]))old[field]=point[field];}
 return [...byTime.values()].sort((a,b)=>Date.parse(a.observedAt)-Date.parse(b.observedAt));
}
function period(points:readonly WeatherSnapshot[],start:number,end:number,type:'observed'|'forecast'):WeatherDailyPeriod|null{
 if(end<=start)return null;
 const source=samples(points.filter(p=>p.type===type));
 const instant=source.filter(p=>Date.parse(p.observedAt)>=start&&Date.parse(p.observedAt)<end);
 const values=(field:'temperature'|'cloudCover'|'windSpeed'|'airPressure')=>instant.map(p=>p[field]).filter(finite).filter(v=>field!=='airPressure'||v>0);
 const average=(v:number[])=>v.length?v.reduce((a,b)=>a+b,0)/v.length:null;
 const temperature=values('temperature'),wind=values('windSpeed');
 let rain=0,rainHours=0,lastEnd=-Infinity;
 for(const p of source){if(!finite(p.precipitation)||p.precipitation<0)continue;const at=Date.parse(p.observedAt);const intervalStart=type==='observed'?at-hour:at,intervalEnd=intervalStart+hour;
  if(intervalStart<start||intervalEnd>end||intervalStart<lastEnd)continue;
  rain+=p.precipitation;rainHours++;lastEnd=intervalEnd;
 }
 if(!instant.length&&!rainHours)return null;
 const timeWindow={startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString()};
 return {timeWindow,temperatureMin:temperature.length?Math.min(...temperature):null,temperatureMax:temperature.length?Math.max(...temperature):null,precipitationTotal:rainHours?rain:null,precipitationCoveredHours:rainHours,expectedHours:(end-start)/hour,maxMeanWindSpeed:wind.length?Math.max(...wind):null,meanAirPressure:average(values('airPressure')),meanCloudCover:average(values('cloudCover')),sampleCount:instant.length,temporalCoverage:weatherTemporalCoverage(instant,timeWindow)};
}
/** Versioned additive context: legacy snapshot point fields retain their original meaning. */
export function summarizeWeatherDay(input:WeatherDailyInput):WeatherDailySummary {
 const timeWindow=localDayWindow(input.date,input.timeZone),now=Date.parse(input.now);
 if(!Number.isFinite(now))throw new Error('INVALID_WEATHER_CLOCK');
 return {version:1,date:input.date,timeZone:input.timeZone,timeWindow,segments:input.locations.flatMap(location=>{
  const localWindow=location.timeZone?localDayWindow(input.date,location.timeZone):timeWindow;
  const localStart=Date.parse(localWindow.startAt),localEnd=Date.parse(localWindow.endAt);
  const from=Math.max(localStart,location.startAt?Date.parse(location.startAt):localStart),to=Math.min(localEnd,location.endAt?Date.parse(location.endAt):localEnd);
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from)return [];
  return [{placeVersionId:location.placeVersionId,placeName:location.placeName,timeZone:location.timeZone??input.timeZone,...(location.stayId?{stayId:location.stayId}:{}),timeWindow:{startAt:new Date(from).toISOString(),endAt:new Date(to).toISOString()},measured:period(location.points,from,Math.min(to,now),'observed'),forecast:now>=localEnd?null:period(location.points,Math.max(from,now),to,'forecast')}];
 }).sort((a,b)=>a.timeWindow.startAt.localeCompare(b.timeWindow.startAt)||a.placeVersionId.localeCompare(b.placeVersionId)||(a.stayId??'').localeCompare(b.stayId??''))};
}
