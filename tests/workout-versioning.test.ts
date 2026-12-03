import { describe, expect, it } from "vitest";
import { workoutExerciseSchema } from "../src/domain/workouts";

describe("ordinary planned workout weight",()=>{
  it("preserves explicit zero and decimal kg while keeping missing weight unknown",()=>{
    expect(workoutExerciseSchema.parse({name:"Syntetisk",weightKg:0})).toMatchObject({weightKg:0});
    expect(workoutExerciseSchema.parse({name:"Syntetisk",weightKg:12.5})).toMatchObject({weightKg:12.5});
    expect(workoutExerciseSchema.parse({name:"Syntetisk"})).not.toHaveProperty("weightKg");
    for(const weightKg of [-1,1001,Infinity,NaN,null])expect(workoutExerciseSchema.safeParse({name:"Syntetisk",weightKg}).success).toBe(false);
  });
});
