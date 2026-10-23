import { describe, expect, it,vi } from "vitest";
import { garminCursor } from "../src/worker/garmin-chain";
import { captureItems, garminWindow, retryDelay, usageCost, callBudget, localDayWindow } from "../src/worker/policy";
import type { ValidatedCaptureItem } from "../src/integrations/openai";
import { ProviderError } from "../src/integrations/types";

describe("worker safety policies", () => {
  it("keeps medical, alternate dates, and disabled auto-log as review drafts", () => {
    const base: ValidatedCaptureItem = { id:"candidate:0",type:"factor",date:"2026-10-22",kind:"day",label:"Mentalt stress",code:"stress",value:true,severity:null,unit:null,evidence:"Mentalt stress",canAutoSave:true,status:"draft",clarification:null };
    const items=captureItems([base,{...base,type:"medical"},{...base,date:"2026-10-21"}],"2026-10-22","day",true);
    expect(items.map(item=>item.status)).toEqual(["saved","draft","draft"]);
    expect(items[0].value).toEqual({code:"stress",label:"Mentalt stress",value:true});
    expect(items.every(item=>/^[0-9a-f-]{36}$/.test(item.id))).toBe(true);
    expect(captureItems([base],"2026-10-22","day",false)[0].status).toBe("draft");
  });
  it("turns symptoms into the repository's structured value contract", () => {
    const item: ValidatedCaptureItem={id:"candidate:0",type:"symptom",date:"2026-10-22",kind:"night",label:"Hodepine",code:"headache",value:"Hodepine",severity:2,unit:null,evidence:"Hodepine styrke 2",canAutoSave:true,status:"draft",clarification:null};
    expect(captureItems([item],"2026-10-22","night",true)[0].value).toEqual({code:"headache",label:"Hodepine",severity:2});
    expect(captureItems([{...item,code:"x".repeat(101)}],"2026-10-22","night",true)[0].status).toBe("draft");
  });
  it("limits initial history to 90 days and recurring refresh to seven", () => {
    expect(garminWindow("2026-10-23",false)).toEqual({from:"2026-07-26",through:"2026-10-23"});
    expect(garminWindow("2026-10-23",true)).toEqual({from:"2026-10-17",through:"2026-10-23"});
  });
  it("resumes an original bounded Garmin chain after midnight without moving its anchor",()=>{
    const chain={anchorDate:"2026-10-23",from:"2026-07-26",through:"2026-10-23"};
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-24T12:00:00Z"));
    try {expect(garminCursor(chain,{nextDate:"2026-07-27",phase:"days"})).toEqual({phase:"days",date:"2026-07-27"});}finally{vi.useRealTimers();}
    expect(()=>garminCursor({...chain,from:"2026-07-25"},{phase:"days"})).toThrow("INVALID_SYNC_WINDOW");
    expect(()=>garminCursor(chain,{nextDate:"2026-10-24",phase:"days"})).toThrow("INVALID_SYNC_CURSOR");
    expect(()=>garminCursor(chain,{nextDate:123,phase:"days"})).toThrow("INVALID_SYNC_CURSOR");
    expect(()=>garminCursor(chain,{from:"2026-07-27",phase:"days"})).toThrow("INVALID_SYNC_WINDOW");
    expect(()=>garminCursor(chain,{phase:"activities",start:1})).toThrow("INVALID_SYNC_CURSOR");
    expect(()=>garminCursor(chain,{phase:"activities",start:null})).toThrow("INVALID_SYNC_CURSOR");
    expect(garminCursor(chain,{phase:"activities",start:99})).toEqual({phase:"activities",start:99});
  });
  it("honors 429 retry-after and never retries unauthorized or cancelled jobs", () => {
    expect(retryDelay(new ProviderError("garmin",429,3600),1)).toBe(3600);
    expect(retryDelay(new ProviderError("garmin",401),1)).toBeUndefined();
    expect(retryDelay({code:"JOB_CANCELLED"},1)).toBeUndefined();
    expect(retryDelay(new ProviderError("met",503),5)).toBeUndefined();
  });
  it("fails closed without verified price rates and bills unknown usage at reservation", () => {
    expect(()=>callBudget("extraction",{})).toThrow("OPENAI_PRICING_UNAVAILABLE");
    const rates={inputUsdPerMillion:1,outputUsdPerMillion:2,audioUsdPerMinute:0.01};
    expect(callBudget("extraction",rates)).toBe(0.108);
    expect(usageCost({inputTokens:1000,outputTokens:100,audioSeconds:null,costUsd:null},"extraction",rates,0.108)).toBeCloseTo(0.0012);
    expect(usageCost(null,"extraction",rates,0.108)).toBe(0.108);
  });
  it("uses actual local day boundaries across Oslo DST instead of assuming 24 hours",()=>{
    expect(localDayWindow("2026-10-25","Europe/Oslo")).toEqual({startAt:"2026-10-24T22:00:00.000Z",endAt:"2026-10-25T23:00:00.000Z"});
    expect(localDayWindow("2026-03-29","Europe/Oslo")).toEqual({startAt:"2026-03-28T23:00:00.000Z",endAt:"2026-03-29T22:00:00.000Z"});
  });
});
