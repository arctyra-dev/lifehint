import { describe, expect, it } from "vitest";
import { workoutCreateSchema, workoutExerciseSchema, workoutFormatSchema } from "../src/domain/workouts";

const base = () => ({name:"Syntetisk formatøkt",exercises:[{name:"Syntetisk øvelse",description:"Original fritekst"}],requestId:crypto.randomUUID()});

describe("synthetic session formats",()=>{
  it("preserves unknown format values and distinguishes explicit zero rest",()=>{
    for(const format of [{type:"standard"},{type:"amrap"},{type:"amrap",durationSeconds:1},{type:"amrap",durationSeconds:14400},{type:"intervals"},{type:"intervals",workSeconds:1,restSeconds:0,rounds:1},{type:"intervals",workSeconds:3600,restSeconds:3600,rounds:99}]){
      expect(workoutFormatSchema.parse(format)).toEqual(format);
      expect(workoutCreateSchema.parse({...base(),format}).format).toEqual(format);
    }
    expect(workoutCreateSchema.parse(base())).not.toHaveProperty("format");
    expect(workoutFormatSchema.parse({type:"intervals"})).not.toHaveProperty("restSeconds");
  });
  it("rejects invalid boundaries, mixed discriminants, null and unknown fields",()=>{
    for(const format of [null,{},[],{type:"hiit"},{type:"standard",durationSeconds:30},{type:"amrap",durationSeconds:null},{type:"amrap",durationSeconds:0},{type:"amrap",durationSeconds:14401},{type:"amrap",durationSeconds:1.5},{type:"amrap",workSeconds:30},{type:"intervals",durationSeconds:30},{type:"intervals",workSeconds:0},{type:"intervals",workSeconds:3601},{type:"intervals",workSeconds:1.5},{type:"intervals",restSeconds:-1},{type:"intervals",restSeconds:3601},{type:"intervals",restSeconds:0.5},{type:"intervals",rounds:0},{type:"intervals",rounds:100},{type:"intervals",rounds:1.5},{type:"intervals",rounds:"3"},{type:"intervals",restSeconds:null}])expect(workoutCreateSchema.safeParse({...base(),format}).success).toBe(false);
  });
  it("rejects fixed reps together with to-failure and leaves dropset steps independent",()=>{
    const failure={name:"Syntetisk øvelse",repetitionMode:"to_failure",dropset:{steps:[{weightKg:12.5,repetitions:8}]}};
    expect(workoutExerciseSchema.parse(failure)).toMatchObject(failure);
    expect(workoutExerciseSchema.safeParse({...failure,repetitions:12}).success).toBe(false);
    expect(workoutExerciseSchema.safeParse({...failure,repetitionMode:"amrap"}).success).toBe(false);
    expect(workoutExerciseSchema.parse({name:"Syntetisk"})).not.toHaveProperty("repetitionMode");
  });
  it("applies session-wide quantity rules across every exercise without changing ordinary sessions",()=>{
    for(const format of [undefined,{type:"standard"}])expect(workoutCreateSchema.safeParse({...base(),format,exercises:[{name:"Syntetisk",sets:3,repetitions:8,durationSeconds:30}]}).success).toBe(true);
    for(const type of ["amrap","intervals"]){
      expect(workoutCreateSchema.safeParse({...base(),format:{type},exercises:[{name:"Først"},{name:"Sist",sets:2}]}).success).toBe(false);
      expect(workoutCreateSchema.safeParse({...base(),format:{type},exercises:[{name:"Syntetisk",repetitionMode:"to_failure"}]}).success).toBe(true);
    }
    expect(workoutCreateSchema.safeParse({...base(),format:{type:"amrap"},exercises:[{name:"Syntetisk",durationSeconds:30}]}).success).toBe(true);
    expect(workoutCreateSchema.safeParse({...base(),format:{type:"intervals"},exercises:[{name:"Først"},{name:"Sist",durationSeconds:30}]}).success).toBe(false);
  });
});
