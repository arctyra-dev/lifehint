import { describe,expect,it } from 'vitest';
import type { WeatherDailyLocation } from '../src/domain/weather-daily';
import { summarizeWeatherDay } from '../src/domain/weather-daily';
import type { WeatherSnapshot } from '../src/integrations/weather';
const point=(at:string,type:'observed'|'forecast'='observed',overrides:Partial<WeatherSnapshot>={}):WeatherSnapshot=>({observedAt:at,date:at.slice(0,10),type,source:type==='observed'?'frost':'met',placeName:'Synthetic',temperature:5,precipitation:1,cloudCover:50,windSpeed:2,airPressure:null,coverage:1,fetchedAt:'2026-10-26T00:00:00Z',label:'Synthetic',units:{temperature:'degC',precipitation:'mm',cloudCover:'%',windSpeed:'m/s',airPressure:'hPa'},...overrides});
const summarize=(date:string,points:WeatherSnapshot[],now='2026-10-26T00:00:00Z',stays:WeatherDailyLocation[]=[{placeVersionId:'a',placeName:'Synthetic A',points}])=>summarizeWeatherDay({date,timeZone:'Europe/Oslo',now,locations:stays});
describe('daily weather',()=>{
 it('does not invent measured or forecast periods without source evidence',()=>{
  const forecast=summarize('2026-10-25',[point('2026-10-25T12:00:00Z','forecast')],'2026-10-25T11:00:00Z').segments[0];
  expect(forecast.measured).toBeNull();expect(forecast.forecast?.sampleCount).toBe(1);
  const observed=summarize('2026-10-25',[point('2026-10-25T10:00:00Z')],'2026-10-25T11:00:00Z').segments[0];
  expect(observed.forecast).toBeNull();expect(observed.measured?.sampleCount).toBe(1);
 });
 it('keeps a complete rainfall interval ending at midnight without an instant sample',()=>{
  const summary=summarize('2026-10-25',[],undefined,[{placeVersionId:'a',placeName:'Synthetic',startAt:'2026-10-25T22:00:00Z',endAt:'2026-10-25T23:00:00Z',points:[point('2026-10-25T23:00:00Z')]}]);
  expect(summary.segments[0].measured).toMatchObject({sampleCount:0,precipitationTotal:1,precipitationCoveredHours:1});
 });
 it('uses both local midnights across 23 and 25 hour days',()=>{for(const [date,hours] of [['2026-03-29',23],['2026-10-25',25]] as const){const s=summarize(date,[]);expect((Date.parse(s.timeWindow.endAt)-Date.parse(s.timeWindow.startAt))/3600000).toBe(hours);}});
 it('sums only complete preceding Frost hours, deduplicates stations, and preserves missing pressure',()=>{const points=[point('2026-10-24T22:00:00Z'),point('2026-10-24T23:00:00Z'),point('2026-10-24T23:00:00Z','observed',{stationId:'second'}),point('2026-10-25T23:00:00Z')];const s=summarize('2026-10-25',points).segments[0].measured!;expect(s.precipitationTotal).toBe(2);expect(s.precipitationCoveredHours).toBe(2);expect(s.expectedHours).toBe(25);expect(s.meanAirPressure).toBeNull();});
 it('keeps separate stays and excludes incomplete rain intervals at arrival',()=>{const points=[point('2026-10-25T10:00:00Z'),point('2026-10-25T11:00:00Z')];const s=summarize('2026-10-25',[],undefined,[{placeVersionId:'a',placeName:'A',points,startAt:'2026-10-25T09:30:00Z',endAt:'2026-10-25T11:00:00Z',stayId:'one'},{placeVersionId:'b',placeName:'B',points,startAt:'2026-10-25T11:00:00Z',endAt:'2026-10-25T12:00:00Z',stayId:'two'}]);expect(s.segments).toHaveLength(2);expect(s.segments[0].measured!.precipitationTotal).toBe(1);expect(s.segments[1].measured!.precipitationTotal).toBeNull();});
 it('splits measured so far from remaining forecast and excludes forecasts from historical days',()=>{const points=[point('2026-10-25T10:00:00Z'),point('2026-10-25T11:00:00Z','forecast'),point('2026-10-25T12:00:00Z','forecast')];const today=summarize('2026-10-25',points,'2026-10-25T11:30:00Z').segments[0];expect(today.measured!.precipitationTotal).toBe(1);expect(today.forecast!.precipitationTotal).toBe(1);expect(summarize('2026-10-25',points).segments[0].forecast).toBeNull();});
 it('is unchanged when retrieval timestamps change and averages known values only',()=>{const points=[point('2026-10-25T10:00:00Z','observed',{airPressure:1000,temperature:2}),point('2026-10-25T11:00:00Z','observed',{airPressure:1020,temperature:9,windSpeed:5})].map(p=>({...p,type:'observed' as const}));const a=summarize('2026-10-25',points);expect(a).toEqual(summarize('2026-10-25',points.map(p=>({...p,fetchedAt:'2026-10-27T00:00:00Z'}))));expect(a.segments[0].measured).toMatchObject({temperatureMin:2,temperatureMax:9,maxMeanWindSpeed:5,meanAirPressure:1010});});
});
