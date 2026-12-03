import {describe,it,expect} from 'vitest';
import {workoutSliderLimits,workoutSliderMaximum} from '../src/components/workout-slider-range';

describe('expandable workout slider ranges',()=>{
 it('doubles a useful starting range and caps the final level exactly',()=>{
  expect(workoutSliderLimits(10,30)).toEqual([10,20,30]);
  expect(workoutSliderLimits(30,200)).toEqual([30,60,120,200]);
  expect(workoutSliderLimits(120,3600)).toEqual([120,240,480,960,1920,3600]);
  expect(workoutSliderLimits(1800,14400)).toEqual([1800,3600,7200,14400]);
  expect(workoutSliderLimits(10,99)).toEqual([10,20,40,80,99]);
 });
 it('distinguishes unknown and zero without confirming a number',()=>{
  expect(workoutSliderMaximum(120,3600,undefined,120)).toBe(120);
  expect(workoutSliderMaximum(120,3600,0,120)).toBe(120);
 });
 it('fits high and off-step values without changing the quantity',()=>{
  expect(workoutSliderMaximum(30,200,61,30)).toBe(120);
  expect(workoutSliderMaximum(1800,14400,1801,1800)).toBe(3600);
  expect(workoutSliderMaximum(10,30,30,10)).toBe(30);
 });
 it('preserves an explicitly expanded range while selected values get smaller',()=>{
  expect(workoutSliderMaximum(30,200,12,120)).toBe(120);
  expect(workoutSliderMaximum(30,200,undefined,120)).toBe(120);
  expect(workoutSliderMaximum(30,200,12,30)).toBe(30);
 });
});
