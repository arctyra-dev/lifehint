import {describe,it,expect} from 'vitest';
import {initialNightArrangement} from '../src/domain/night-default';
import type {DayView,DailyEntry} from '../src/contracts';
const day=(kind:'day'|'night',date='2026-10-27',entry:DailyEntry|null=null)=>({kind,date,entry}) as Pick<DayView,'kind'|'date'|'entry'>;
describe('explicit synthetic night defaults',()=>{
 it('suggests a preference only for a new current or future night',()=>{
  expect(initialNightArrangement(day('night'),'shared_bed','2026-10-27')).toBe('shared_bed');
  expect(initialNightArrangement(day('night','2026-10-28'),'alone','2026-10-27')).toBe('alone');
  expect(initialNightArrangement(day('night','2026-10-26'),'shared_room','2026-10-27')).toBeNull();
  expect(initialNightArrangement(day('day'),'shared_bed','2026-10-27')).toBeNull();
  expect(initialNightArrangement(day('night'),null,'2026-10-27')).toBeNull();
 });
 it('preserves a saved value, saved unanswered and legacy unanswered over any default',()=>{
  for(const sleepingArrangement of ['alone',null,undefined] as const){
   const entry={sleepingArrangement} as DailyEntry;
   expect(initialNightArrangement(day('night','2026-10-27',entry),'shared_bed','2026-10-27')).toBe(sleepingArrangement??null);
  }
 });
});
