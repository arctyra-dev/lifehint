/** Database-only Garmin observations. No provider request or inferred medical status. */
export interface EventMetricSeries {
  code:string;
  label:string;
  unit:string;
  points:{date:string;value:number|null}[];
  observedDays:number;
}
export interface EventMetricsView {
  eventId:string;
  provider:'garmin';
  timeZone:string;
  eventInterval:{from:string;to:string|null};
  displayedInterval:{from:string;to:string};
  endUnknown:boolean;
  previousFrom:string|null;
  nextFrom:string|null;
  series:EventMetricSeries[];
}
const DAY=86_400_000;
const PAGE_DAYS=366;
const definitions=[
  {code:'stress',label:'Stress',unit:'score'},
  {code:'resting_hr',label:'Hvilepuls',unit:'bpm'},
  {code:'hrv_overnight',label:'HRV gjennom natten',unit:'ms'},
  {code:'body_battery_morning',label:'Body Battery ved oppvåkning',unit:'score'},
  {code:'body_battery_current',label:'Siste Body Battery',unit:'score'},
  {code:'body_battery_charged',label:'Body Battery ladet',unit:'score'},
  {code:'sleep_duration',label:'Søvnlengde',unit:'s'},
  {code:'sleep_score',label:'Søvnscore',unit:'score'},
  {code:'steps',label:'Skritt',unit:'steps'},
] as const;
function instant(date:string){
  const value=Date.parse(`${date}T12:00:00Z`);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(value)||new Date(value).toISOString().slice(0,10)!==date)throw new RangeError('Invalid calendar date');
  return value;
}
function shifted(date:string,days:number){return new Date(instant(date)+days*DAY).toISOString().slice(0,10);}
export function eventMetricWindow(interval:{from:string;to:string|null},today:string,query:{from?:string;to?:string}={}){
  instant(interval.from);instant(today);if(interval.to)instant(interval.to);
  const last=interval.to&&interval.to<today?interval.to:today;
  const from=query.from??interval.from;
  const defaultEnd=shifted(from,PAGE_DAYS-1);
  const to=query.to??(defaultEnd<last?defaultEnd:last);
  instant(from);instant(to);
  if(from<interval.from||to>last||from>to||(instant(to)-instant(from))/DAY>=PAGE_DAYS)throw new RangeError('Measurement interval outside allowed window');
  const earlier=shifted(from,-PAGE_DAYS);
  return {from,to,previousFrom:from>interval.from?(earlier<interval.from?interval.from:earlier):null,nextFrom:to<last?shifted(to,1):null,endUnknown:interval.to===null};
}
export function buildEventMetricSeries(from:string,to:string,metrics:readonly {date:string;code:string;unit:string;value:number|null}[]):EventMetricSeries[]{
  const count=(instant(to)-instant(from))/DAY+1;
  if(count<1||count>PAGE_DAYS)throw new RangeError('Invalid measurement series interval');
  const days=Array.from({length:count},(_,index)=>shifted(from,index));
  return definitions.map(definition=>{
    const values=new Map(metrics.filter(metric=>metric.code===definition.code&&metric.unit===definition.unit).map(metric=>[metric.date,metric.value]));
    const points=days.map(date=>{const value=values.get(date);return {date,value:typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null};});
    return {...definition,points,observedDays:points.filter(point=>point.value!==null).length};
  });
}
