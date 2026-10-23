import { describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
import { runNextJob } from "../src/worker/runtime";
import type { ClaimedJob } from "../src/server/queue";
import { ProviderError } from "../src/integrations/types";

const job: ClaimedJob={id:crypto.randomUUID(),userId:crypto.randomUUID(),kind:"capture",payload:{userId:"untrusted"},accountGeneration:1,connectionGeneration:null,provider:null,leaseToken:crypto.randomUUID(),messageId:1,attempts:1};
describe("worker job lifecycle",()=>{
  it("completes trusted claimed jobs after handler persistence",async()=>{
    const events:string[]=[];
    await runNextJob({claim:async()=>job,renew:async()=>{},complete:async()=>{events.push("complete");},fail:async()=>{events.push("failed");},handle:async claimed=>{events.push(claimed.userId);}});
    expect(events).toEqual([job.userId,"complete"]);
  });
  it("requeues rate limits with a safe message without leaking error content",async()=>{
    let failure:unknown;
    await runNextJob({claim:async()=>job,renew:async()=>{},complete:async()=>{throw new Error("Unexpected completion");},fail:async(_job,message,delay)=>{failure={message,delay};},handle:async()=>{throw new ProviderError("openai",429,123);}});
    expect(failure).toEqual({message:"Tjenesten er midlertidig utilgjengelig. Prøver igjen.",delay:123});
  });
  it("does not resurrect cancelled work when lease validation rejects writes",async()=>{
    const events:string[]=[];
    await runNextJob({claim:async()=>job,renew:async()=>{},complete:async()=>{events.push("complete");},fail:async()=>{throw {code:"JOB_CANCELLED"};},handle:async()=>{throw {code:"JOB_CANCELLED",message:"private text"};}});
    expect(events).toEqual([]);
  });
});
