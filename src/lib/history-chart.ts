import type { DayView } from '@/contracts';

export function historyChartSeries(days:DayView[],code:string,unit:string){
 return (['day','night'] as const).flatMap(kind=>{
  const rows=days.filter(day=>day.kind===kind);
  if(!rows.some(day=>day.metrics.some(metric=>metric.code===code&&metric.unit===unit)))return [];
  return [{kind,points:rows.map(day=>({date:day.date,value:day.metrics.find(metric=>metric.code===code&&metric.unit===unit)?.value??null}))}];
 });
}
