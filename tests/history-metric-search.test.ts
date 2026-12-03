import { describe, expect, it } from 'vitest';
import { visibleHistoryMetrics } from '../src/app/(app)/history/history-model';

describe('metric search',()=>{
 it('keeps selected choices visible while matching label and unit, without changing their order',()=>{
  const options:[string,{label:string;unit:string}][]=[['steps:count',{label:'Skritt',unit:'count'}],['hrv:ms',{label:'HRV',unit:'ms'}],['sleep:timer',{label:'Søvn',unit:'timer'}]];
  expect(visibleHistoryMetrics(options,['steps:count'],' MS ').map(([key])=>key)).toEqual(['steps:count','hrv:ms']);
  expect(visibleHistoryMetrics(options,[],'ingen treff')).toEqual([]);
  expect(visibleHistoryMetrics(options,[],'').length).toBe(3);
 });
});
