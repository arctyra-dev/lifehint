import { describe, expect, it } from "vitest";
import { workoutProgramOrderSchema, reorderVisiblePrograms } from "../src/domain/workout-program-order";

const a="10000000-0000-4000-8000-000000000001", b="10000000-0000-4000-8000-000000000002", c="10000000-0000-4000-8000-000000000003";
describe("owner program layout requests",()=>{
  it("accepts complete UUID orders including an empty account",()=>{
    for(const ids of [[],[a],[c,a,b]]){
      const input={programIds:ids,expectedOrder:[...ids].reverse(),requestId:crypto.randomUUID()};
      expect(workoutProgramOrderSchema.parse(input)).toEqual(input);
    }
  });
  it("rejects duplicate IDs, invalid IDs, missing concurrency guards and owner overrides",()=>{
    const input={programIds:[b,a],expectedOrder:[a,b],requestId:crypto.randomUUID()};
    for(const extra of [{programIds:[a,a]},{expectedOrder:[a,a]},{programIds:["invalid"]},{expectedOrder:null},{requestId:"bad"},{userId:c},{programIds:[null]}])expect(workoutProgramOrderSchema.safeParse({...input,...extra}).success).toBe(false);
    expect(workoutProgramOrderSchema.safeParse({programIds:[a],requestId:input.requestId}).success).toBe(false);
  });
});
describe("moving visible program groups within the complete layout",()=>{
  const all=["active-a","hidden-a","active-b","hidden-b","active-c"];
  const visible=["active-a","active-b","active-c"];
  it("moves forward and backward while keeping hidden groups in their existing slots",()=>{
    expect(reorderVisiblePrograms(all,visible,"active-a","active-c")).toEqual(["active-b","hidden-a","active-c","hidden-b","active-a"]);
    expect(reorderVisiblePrograms(all,visible,"active-c","active-a")).toEqual(["active-c","hidden-a","active-a","hidden-b","active-b"]);
    expect(all).toEqual(["active-a","hidden-a","active-b","hidden-b","active-c"]);
  });
  it("uses full order for slots and leaves no-ops or invalid selections unchanged",()=>{
    expect(reorderVisiblePrograms(all,[...visible].reverse(),"active-c","active-a")).toEqual(["active-c","hidden-a","active-a","hidden-b","active-b"]);
    for(const [shown,moved,target] of [[visible,"active-a","active-a"],[visible,"hidden-a","active-a"],[visible,"active-a","unknown"],[["active-a","active-a"],"active-a","active-b"],[["active-a","unknown"],"active-a","unknown"]] as const)expect(reorderVisiblePrograms(all,shown,moved,target)).toEqual(all);
  });
});
