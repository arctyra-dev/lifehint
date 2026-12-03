import { describe,expect,it } from 'vitest';
import { buildEventMetricSeries,eventMetricWindow } from '../src/domain/event-metrics';

describe('event measurement calendar windows',()=>{
  it('includes both event boundary dates and pages long intervals without silently cropping',()=>{
    expect(eventMetricWindow({from:'2024-01-01',to:'2026-01-01'},'2026-10-25')).toEqual({from:'2024-01-01',to:'2024-12-31',previousFrom:null,nextFrom:'2025-01-01',endUnknown:false});
    expect(eventMetricWindow({from:'2024-01-01',to:'2026-01-01'},'2026-10-25',{from:'2025-01-01'})).toEqual({from:'2025-01-01',to:'2026-01-01',previousFrom:'2024-01-01',nextFrom:null,endUnknown:false});
  });
  it('marks unknown event endings explicitly and excludes future dates from the measurement window',()=>{
    expect(eventMetricWindow({from:'2026-10-24',to:null},'2026-10-25')).toMatchObject({from:'2026-10-24',to:'2026-10-25',endUnknown:true});
    expect(eventMetricWindow({from:'2026-10-24',to:'2026-11-02'},'2026-10-25')).toMatchObject({to:'2026-10-25',endUnknown:false});
  });
  it('rejects impossible dates, reversed ranges, outside dates and oversized explicit windows',()=>{
    const interval={from:'2024-01-01',to:'2026-01-01'};
    for(const query of [{from:'2024-02-30'},{from:'2023-12-31'},{from:'2026-01-02'},{from:'2024-02-02',to:'2024-02-01'},{from:'2024-01-01',to:'2025-01-01'}])expect(()=>eventMetricWindow(interval,'2026-10-25',query)).toThrow();
  });
});

describe('event measurement series',()=>{
  it('preserves true zero, represents missing days as null and separates semantic codes and units',()=>{
    const series=buildEventMetricSeries('2026-03-28','2026-03-30',[
      {date:'2026-03-28',code:'stress',unit:'score',value:0},
      {date:'2026-03-30',code:'stress',unit:'score',value:41},
      {date:'2026-03-28',code:'hrv_overnight',unit:'ms',value:37},
      {date:'2026-03-28',code:'hrv_7day',unit:'ms',value:70},
      {date:'2026-03-29',code:'hrv_overnight',unit:'score',value:99},
      {date:'2026-03-27',code:'stress',unit:'score',value:90},
    ]);
    expect(series.find(item=>item.code==='stress')).toMatchObject({unit:'score',observedDays:2,points:[{date:'2026-03-28',value:0},{date:'2026-03-29',value:null},{date:'2026-03-30',value:41}]});
    expect(series.find(item=>item.code==='hrv_overnight')?.points).toEqual([{date:'2026-03-28',value:37},{date:'2026-03-29',value:null},{date:'2026-03-30',value:null}]);
    expect(series.some(item=>item.code==='hrv_7day')).toBe(false);
    expect(series.find(item=>item.code==='sleep_duration')).toMatchObject({unit:'s',observedDays:0});
  });
});
