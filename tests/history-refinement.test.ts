import { describe,expect,it } from 'vitest';
import { groupHistoryDates,filterHistorySource,filterHistoryMetrics,validHistoryDate,hasHistoryData } from '../src/app/(app)/history/history-model';
import type { DayView, WeatherDailyPeriod } from '../src/contracts';
const day=(date:string,kind:'day'|'night'):DayView=>({date,kind,entry:null,metrics:[],sleep:null,activities:[],weather:null,events:[]});
describe('date-first diary model',()=>{
 it('filters mixed daily weather periods by their own source independently of the parent',()=>{
  const original=day('2026-10-20','day');
  const timeWindow={startAt:'2026-10-19T22:00:00Z',endAt:'2026-10-20T22:00:00Z'};
  const period:WeatherDailyPeriod={timeWindow,temperatureMin:4,temperatureMax:9,precipitationTotal:null,precipitationCoveredHours:0,expectedHours:24,maxMeanWindSpeed:null,meanAirPressure:null,meanCloudCover:null,sampleCount:2,temporalCoverage:1};
  original.weather={type:'forecast',source:'met',date:original.date,placeName:'Synthetic',temperature:null,cloudCover:null,precipitation:null,windSpeed:null,coverage:1,fetchedAt:timeWindow.startAt,label:'Synthetic',dailySummary:{version:1,date:original.date,timeZone:'Europe/Oslo',timeWindow,segments:[{placeVersionId:'synthetic',placeName:'Synthetic',timeWindow,measured:period,forecast:period}]}};
  const frost=filterHistorySource([original],'frost')[0].weather;
  expect(frost?.dailySummary?.segments[0]).toMatchObject({measured:period,forecast:null});
  original.weather.source='frost';
  const met=filterHistorySource([original],'met')[0].weather;
  expect(met?.dailySummary?.segments[0]).toMatchObject({measured:null,forecast:period});
  expect(filterHistorySource([original],'manual')[0].weather).toBeNull();
  expect(filterHistorySource([original],'garmin')[0].weather).toBeNull();
  expect(original.weather.dailySummary?.segments[0]).toMatchObject({measured:period,forecast:period});
  original.weather.dailySummary!.segments[0].forecast=null;
  expect(filterHistorySource([original],'met')[0].weather).toBeNull();
  delete original.weather.dailySummary;
  expect(filterHistorySource([original],'frost')[0].weather).toBe(original.weather);
  expect(filterHistorySource([original],'met')[0].weather).toBeNull();
  original.weather.source='manual';
  expect(filterHistorySource([original],'manual')[0].weather).toBe(original.weather);
 });
 it('groups day and night together newest first without inferring missing nights',()=>{const groups=groupHistoryDates([day('2026-10-20','night'),day('2026-10-21','day'),day('2026-10-20','day')]);expect(groups.map(g=>g.date)).toEqual(['2026-10-21','2026-10-20']);expect(groups[0].night).toBeUndefined();expect(groups[1].night?.kind).toBe('night');expect(groups[1].day?.kind).toBe('day');});
 it('keeps sources and metric units distinct without modifying source data',()=>{const original=day('2026-10-20','day');original.metrics=[{code:'sleep',label:'Sleep',unit:'s',value:3600,date:original.date,source:{provider:'garmin'}},{code:'sleep',label:'Sleep',unit:'h',value:1,date:original.date,source:{provider:'sheet'}}];const filtered=filterHistorySource([original],'garmin');expect(filtered[0].metrics).toHaveLength(1);expect(filterHistoryMetrics([original],['sleep:h'])[0].metrics[0].unit).toBe('h');expect(original.metrics).toHaveLength(2);});
 it('recognizes data by source in days and nights without treating missing values as zero',()=>{
  const dayRow=day('2026-10-25','day'),nightRow=day('2026-10-25','night');
  nightRow.metrics=[{code:'sleep',label:'Søvn',unit:'s',value:0,date:nightRow.date,source:{provider:'garmin'}}];
  expect(hasHistoryData(filterHistorySource([dayRow,nightRow],'garmin'))).toBe(true);
  expect(hasHistoryData(filterHistorySource([dayRow,nightRow],'manual'))).toBe(false);
  expect(groupHistoryDates(filterHistorySource([dayRow,nightRow],'manual'))[0]).toMatchObject({date:'2026-10-25',day:{kind:'day'},night:{kind:'night'}});
  nightRow.metrics[0].value=null;expect(hasHistoryData([dayRow,nightRow])).toBe(false);expect(hasHistoryData([])).toBe(false);
  dayRow.metrics=[{code:'steps',label:'Skritt',unit:'count',value:1,date:dayRow.date,source:{provider:'demo'}}];expect(hasHistoryData(filterHistorySource([dayRow,nightRow],'demo'))).toBe(true);
 });
 it.each(['day','night'] as const)('detects each source-filtered record type on its own for %s',kind=>{
  const date='2026-10-25',stamp='2026-10-25T12:00:00Z';
  const entry:NonNullable<DayView['entry']>={id:'synthetic-entry',date,kind,energy:null,quality:null,note:'syntetisk',factors:[],symptoms:[],rememberedLater:false,revision:1,createdAt:stamp,updatedAt:stamp,source:{provider:'manual'}};
  const sleep:NonNullable<DayView['sleep']>={id:'synthetic-sleep',nightDate:date,startAt:null,endAt:null,durationSeconds:null,score:null,source:{provider:'garmin'}};
  const activity:DayView['activities'][number]={id:'synthetic-activity',name:'syntetisk',type:'other',startAt:stamp,durationSeconds:0,distanceMeters:null,source:{provider:'garmin'}};
  const event:DayView['events'][number]={id:'synthetic-event',type:'other',title:'syntetisk',startDate:date,endDate:null,notes:'',source:{provider:'manual'}};
  const cases:[Partial<DayView>,string][]=[[{entry},'manual'],[{sleep},'garmin'],[{activities:[activity]},'garmin'],[{events:[event]},'manual']];
  for(const [content,source] of cases){const row={...day(date,kind),...content};expect(hasHistoryData(filterHistorySource([row],source))).toBe(true);expect(hasHistoryData(filterHistorySource([row],'demo'))).toBe(false);}
 });
 it.each(['day','night'] as const)('recognizes only the matching weather segments for %s',kind=>{
  const date='2026-10-25',timeWindow={startAt:'2026-10-24T22:00:00Z',endAt:'2026-10-25T23:00:00Z'};
  const period:WeatherDailyPeriod={timeWindow,temperatureMin:null,temperatureMax:null,precipitationTotal:0,precipitationCoveredHours:25,expectedHours:25,maxMeanWindSpeed:null,meanAirPressure:null,meanCloudCover:null,sampleCount:1,temporalCoverage:1};
  const row=day(date,kind);row.weather={type:'forecast',source:'met',date,placeName:'Syntetisk sted',temperature:null,cloudCover:null,precipitation:null,windSpeed:null,coverage:1,fetchedAt:timeWindow.startAt,label:'Syntetisk vær',dailySummary:{version:1,date,timeZone:'Europe/Oslo',timeWindow,segments:[{placeVersionId:'synthetic',placeName:'Syntetisk sted',timeWindow,measured:period,forecast:null}]}};
  expect(hasHistoryData(filterHistorySource([row],'frost'))).toBe(true);expect(hasHistoryData(filterHistorySource([row],'met'))).toBe(false);
  row.weather.dailySummary!.segments[0].measured=null;row.weather.dailySummary!.segments[0].forecast=period;
  expect(hasHistoryData(filterHistorySource([row],'met'))).toBe(true);expect(hasHistoryData(filterHistorySource([row],'frost'))).toBe(false);
 });
 it('rejects impossible or future dates before a read',()=>{expect(validHistoryDate('2026-02-30','2026-10-24')).toBe(false);expect(validHistoryDate('2026-10-25','2026-10-24')).toBe(false);expect(validHistoryDate('2026-10-24','2026-10-24')).toBe(true);expect(validHistoryDate('bad','2026-10-24')).toBe(false);});
});
