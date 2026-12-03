import {describe,expect,it} from 'vitest';
import {calculateMoon} from '../src/domain/moon';

describe('lunar context at local noon',()=>{
 it('distinguishes illuminated percentage from progress through the lunar cycle',()=>{
  // Independently known events: 2024-04-08 total solar eclipse/new moon, 2024-03-25 full moon.
  const fresh=calculateMoon('2024-04-08','UTC')!;
  const full=calculateMoon('2024-03-25','UTC')!;
  expect(fresh).not.toBeNull();expect(full).not.toBeNull();
  expect(fresh.phase).toBe('new');expect(fresh.illuminationPercent).toBeLessThan(1);
  expect(full.phase).toBe('full');expect(full.illuminationPercent).toBeGreaterThan(99);
 });
 it('distinguishes waxing and waning even when illumination is similar',()=>{
  expect(calculateMoon('2024-04-11','UTC')!.phase).toBe('waxing_crescent');
  expect(calculateMoon('2024-04-05','UTC')!.phase).toBe('waning_crescent');
 });
 it.each([
  ['2026-03-29','Europe/Oslo','2026-03-29T10:00:00.000Z'],
  ['2026-10-25','Europe/Oslo','2026-10-25T11:00:00.000Z'],
  ['2026-10-23','Pacific/Kiritimati','2026-10-22T22:00:00.000Z'],
  ['2026-10-23','America/Los_Angeles','2026-10-23T19:00:00.000Z'],
 ])('uses local noon on %s in %s',(date,zone,instant)=>{
  expect(calculateMoon(date,zone)).toMatchObject({referenceAt:instant,timeZone:zone,calculation:'astronomy-engine-2.1.19'});
 });
 it('leaves nonexistent local dates and invalid inputs unknown',()=>{
  expect(calculateMoon('2011-12-30','Pacific/Apia')).toBeNull();
  expect(calculateMoon('2026-02-30','UTC')).toBeNull();
  expect(calculateMoon('2026-10-23','invalid-zone')).toBeNull();
 });
});
