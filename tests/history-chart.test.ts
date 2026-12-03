import { expect, it } from 'vitest';
import { historyChartSeries } from '../src/lib/history-chart';
import type { DayView } from '../src/contracts';
const row=(date:string,kind:'day'|'night',value:number|null):DayView=>({date,kind,entry:null,sleep:null,activities:[],weather:null,events:[],metrics:value===null?[]:[{code:'hrv',label:'HRV',unit:'ms',value,date,source:{provider:'demo'}}]});
it('plots a night-only measurement on its night-to date and keeps day measurements separate',()=>{
 const days=[row('2026-10-25','night',42),row('2026-10-25','day',60),row('2026-10-26','night',null)];
 expect(historyChartSeries(days,'hrv','ms')).toEqual([{kind:'day',points:[{date:'2026-10-25',value:60}]},{kind:'night',points:[{date:'2026-10-25',value:42},{date:'2026-10-26',value:null}]}]);
 expect(historyChartSeries([days[0]],'hrv','ms')).toEqual([{kind:'night',points:[{date:'2026-10-25',value:42}]}]);
});
