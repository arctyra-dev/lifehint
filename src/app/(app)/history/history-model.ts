import type { DayView, WeatherView } from '@/contracts';
export function validHistoryDate(value:string,today:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value>today)return false;const date=new Date(value+'T12:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;}
export function groupHistoryDates(days:DayView[]){const dates=new Map<string,{date:string;day?:DayView;night?:DayView}>();for(const day of days){const group=dates.get(day.date)??{date:day.date};group[day.kind]=day;dates.set(day.date,group);}return [...dates.values()].sort((a,b)=>b.date.localeCompare(a.date));}
function filterWeatherSource(weather:WeatherView|null,source:string):WeatherView|null{
 if(!weather?.dailySummary)return weather?.source===source?weather:null;
 const segments=weather.dailySummary.segments.map(segment=>({...segment,measured:source==='frost'?segment.measured:null,forecast:source==='met'?segment.forecast:null})).filter(segment=>segment.measured||segment.forecast);
 return segments.length?{...weather,dailySummary:{...weather.dailySummary,segments}}:null;
}
export function filterHistorySource(days:DayView[],source:string):DayView[]{return days.map(day=>source==='all'?day:{...day,entry:day.entry?.source.provider===source?day.entry:null,metrics:day.metrics.filter(m=>m.source.provider===source),activities:day.activities.filter(a=>a.source.provider===source),sleep:day.sleep?.source.provider===source?day.sleep:null,weather:filterWeatherSource(day.weather,source),events:day.events.filter(e=>e.source.provider===source)});}
export function filterHistoryMetrics(days:DayView[],keys:string[]):DayView[]{return days.map(day=>({...day,metrics:day.metrics.filter(metric=>keys.includes(`${metric.code}:${metric.unit}`))}));}
export function visibleHistoryMetrics<T extends {label:string;unit:string|null}>(options:[string,T][],selected:string[],query:string):[string,T][]{
 const term=query.trim().toLocaleLowerCase('nb');
 return options.filter(([key,metric])=>selected.includes(key)||`${metric.label} ${metric.unit??''}`.toLocaleLowerCase('nb').includes(term));
}
/** Inspect source-filtered records; calendar scaffolding and missing metric values are not observations. */
export function hasHistoryData(days:DayView[]){return days.some(day=>!!day.entry||!!day.sleep||!!day.weather||day.metrics.some(metric=>metric.value!==null&&metric.value!==undefined)||day.activities.length>0||day.events.length>0);}
