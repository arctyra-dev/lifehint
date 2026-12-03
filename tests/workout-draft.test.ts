import {describe,expect,it} from 'vitest';
import {workoutExercisesForFormat} from '../src/domain/workout-draft';
const exercise={name:'Syntetisk øvelse',description:'Behold teksten',sets:3,repetitions:10,durationSeconds:30,dropset:{steps:[{weightKg:20,repetitions:8}]}};
describe('session format drafts',()=>{
 it('omits only session-managed fields while preserving the ordinary draft for switching back',()=>{
  const amrap=workoutExercisesForFormat([exercise],{type:'amrap',durationSeconds:600})[0];
  expect(amrap).not.toHaveProperty('sets');expect(amrap.durationSeconds).toBe(30);expect(amrap.repetitions).toBe(10);
  const interval=workoutExercisesForFormat([exercise],{type:'intervals',workSeconds:40,restSeconds:0,rounds:4})[0];
  expect(interval).not.toHaveProperty('sets');expect(interval).not.toHaveProperty('durationSeconds');expect(interval.dropset).toEqual(exercise.dropset);
  expect(workoutExercisesForFormat([exercise],undefined)).toEqual([exercise]);expect(exercise.sets).toBe(3);expect(exercise.durationSeconds).toBe(30);
 });
});
