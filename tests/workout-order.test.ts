import { describe, expect, it } from "vitest";
import { workoutExerciseOrderSchema } from "../src/domain/workouts";

describe("synthetic workout exercise order",()=>{
  it("accepts bounded permutations without changing their original indices",()=>{
    for(const exerciseOrder of [[0],[2,0,1],Array.from({length:80},(_,index)=>79-index)]){
      const input={exerciseOrder,expectedRevision:1,requestId:crypto.randomUUID()};
      expect(workoutExerciseOrderSchema.parse(input)).toEqual(input);
    }
  });
  it("rejects duplicates, gaps, invalid indices, stale-shape values and extra keys",()=>{
    const base={expectedRevision:1,requestId:crypto.randomUUID()};
    for(const exerciseOrder of [[],[1],[0,2],[0,0],[-1,0],[0,1.5],["0"],[null],Array.from({length:81},(_,i)=>i),null])expect(workoutExerciseOrderSchema.safeParse({...base,exerciseOrder}).success).toBe(false);
    expect(workoutExerciseOrderSchema.safeParse({...base,exerciseOrder:[0],expectedRevision:0}).success).toBe(false);
    expect(workoutExerciseOrderSchema.safeParse({...base,exerciseOrder:[0],exercises:[]}).success).toBe(false);
  });
});
