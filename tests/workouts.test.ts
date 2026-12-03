import { describe, expect, it } from "vitest";
import { workoutCreateSchema, workoutArchiveSchema, activityWorkoutInputSchema } from "../src/domain/workouts";

describe("synthetic workout template inputs", () => {
  it("preserves ordered text prescriptions and trims labels without guessing quantities", () => {
    expect(workoutCreateSchema.parse({name:" Syntetisk A ",exercises:[{name:" Øvelse 1 ",description:" 3 sett, etter eget opplegg "},{name:"Øvelse 2"}],requestId:crypto.randomUUID()})).toMatchObject({name:"Syntetisk A",exercises:[{name:"Øvelse 1",description:"3 sett, etter eget opplegg"},{name:"Øvelse 2",description:""}]});
  });
  it("rejects empty, excessive, overridden or owner-supplied inputs", () => {
    const valid={name:"Syntetisk A",exercises:[{name:"Øvelse"}],requestId:crypto.randomUUID()};
    for(const input of [{...valid,name:" "},{...valid,exercises:[]},{...valid,exercises:Array.from({length:81},()=>({name:"Øvelse"}))},{...valid,userId:crypto.randomUUID()},{...valid,exercises:[{name:"Øvelse",unsupportedField:3}]}]) expect(workoutCreateSchema.safeParse(input).success).toBe(false);
  });
  it("only allows archive metadata, and revisioned link/unlink without exercise overrides", () => {
    expect(workoutArchiveSchema.safeParse({archived:true,expectedRevision:1,requestId:crypto.randomUUID()}).success).toBe(true);
    expect(workoutArchiveSchema.safeParse({archived:true,name:"Endret",expectedRevision:1,requestId:crypto.randomUUID()}).success).toBe(false);
    expect(activityWorkoutInputSchema.parse({templateId:null,expectedRevision:0,requestId:crypto.randomUUID()}).templateId).toBeNull();
    expect(activityWorkoutInputSchema.safeParse({templateId:crypto.randomUUID(),expectedRevision:1,requestId:crypto.randomUUID(),exercises:[]}).success).toBe(false);
  });
});
