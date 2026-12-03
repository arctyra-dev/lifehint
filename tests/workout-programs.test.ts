import { describe, expect, it } from "vitest";
import { workoutCreateSchema, workoutProgramCreateSchema, workoutProgramUpdateSchema, workoutProgramMembershipSchema } from "../src/domain/workouts";

describe("synthetic structured workout prescriptions and programs", () => {
  const base = () => ({ name: "Syntetisk økt", exercises: [{ name: "Syntetisk øvelse" }], requestId: crypto.randomUUID() });
  it("retains explicit quantities while leaving missing quantities unknown", () => {
    const exercise = { name: "Syntetisk øvelse", description: "Original 3 x tekst", sets: 3, repetitions: 12, durationSeconds: 60, dropset: { drops: 2, repetitions: 8, reductionPercent: 20 } };
    expect(workoutCreateSchema.parse({ ...base(), exercises: [exercise] }).exercises).toEqual([exercise]);
    const old = workoutCreateSchema.parse(base()).exercises[0];
    for (const key of ["sets", "repetitions", "durationSeconds", "dropset"]) expect(old).not.toHaveProperty(key);
    expect(workoutCreateSchema.parse({ ...base(), programId: null }).programId).toBeNull();
  });
  it("rejects out-of-range, fractional, null and unknown quantities", () => {
    for (const extra of [{sets:0},{sets:31},{sets:1.5},{sets:null},{repetitions:201},{repetitions:0},{durationSeconds:0},{durationSeconds:14401},{dropset:null},{dropset:{drops:11}},{dropset:{drops:0}},{dropset:{repetitions:201}},{dropset:{reductionPercent:91}},{dropset:{reductionPercent:0}},{dropset:{surprise:true}}]) {
      expect(workoutCreateSchema.safeParse({ ...base(), exercises: [{ name: "Syntetisk øvelse", ...extra }] }).success).toBe(false);
    }
    expect(workoutCreateSchema.safeParse({ ...base(), exercises: [{ name: "Syntetisk øvelse", sets:30, repetitions:200, durationSeconds:14400, dropset:{drops:10,repetitions:200,reductionPercent:90} }] }).success).toBe(true);
  });
  it("requires explicit revisioned changes and rejects owner overrides", () => {
    const requestId = crypto.randomUUID();
    expect(workoutProgramCreateSchema.parse({name:" Syntetisk oppsett ",requestId}).name).toBe("Syntetisk oppsett");
    expect(workoutProgramCreateSchema.safeParse({name:"A",requestId,userId:crypto.randomUUID()}).success).toBe(false);
    expect(workoutProgramUpdateSchema.safeParse({expectedRevision:1,requestId}).success).toBe(false);
    expect(workoutProgramUpdateSchema.safeParse({archived:false,expectedRevision:1,requestId}).success).toBe(true);
    expect(workoutProgramMembershipSchema.safeParse({programId:null,expectedRevision:1,requestId}).success).toBe(true);
    expect(workoutProgramMembershipSchema.safeParse({expectedRevision:1,requestId}).success).toBe(false);
  });
  it("preserves ordered dropset steps with their own explicit kg and repetition values",()=>{
    const dropset={steps:[{weightKg:20,repetitions:8},{weightKg:12.5,repetitions:6},{weightKg:0},{}]};
    expect(workoutCreateSchema.parse({...base(),exercises:[{name:'Syntetisk trinnøvelse',dropset}]}).exercises[0].dropset).toEqual(dropset);
    expect(workoutCreateSchema.parse({...base(),exercises:[{name:'Syntetisk trinnøvelse',dropset:{steps:[{}]}}]}).exercises[0].dropset).toEqual({steps:[{}]});
  });
  it("rejects invalid dropset steps and mixed legacy/per-step prescriptions",()=>{
    const invalid=[{steps:[]},{steps:Array.from({length:11},()=>({}))},{steps:[{weightKg:-1}]},{steps:[{weightKg:1001}]},{steps:[{weightKg:null}]},{steps:[{weightKg:'20'}]},{steps:[{repetitions:0}]},{steps:[{repetitions:201}]},{steps:[{repetitions:1.5}]},{steps:[{weight:20}]},{steps:[{}],reductionPercent:20},{steps:[{}],drops:2}];
    for(const dropset of invalid)expect(workoutCreateSchema.safeParse({...base(),exercises:[{name:'Syntetisk trinnøvelse',dropset}]}).success).toBe(false);
  });
});
