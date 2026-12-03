import type {WorkoutExercise,WorkoutFormat} from './workouts';

/** Keep inactive values in the in-memory draft, outside the selected format's payload. */
export function workoutExercisesForFormat(exercises:WorkoutExercise[],format:WorkoutFormat|undefined):WorkoutExercise[]{
  return exercises.map(exercise=>{
    const selected={...exercise};
    if(format&&format.type!=='standard')delete selected.sets;
    if(format?.type==='intervals')delete selected.durationSeconds;
    return selected;
  });
}
