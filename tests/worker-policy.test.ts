import { describe, expect, it,vi } from "vitest";
import { garminCursor } from "../src/worker/garmin-chain";
import { captureItems, garminWindow, garminScheduleSlot, retryDelay, usageCost, callBudget, localDayWindow } from "../src/worker/policy";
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
  it("gives Garmin eight stable three-hour UTC slots per day", () => {
    const slots=Array.from({length:24},(_,hour)=>garminScheduleSlot(new Date(`2026-10-24T${String(hour).padStart(2,"0")}:59:59Z`)));
    expect([...new Set(slots)]).toEqual(["2026-10-24:00","2026-10-24:03","2026-10-24:06","2026-10-24:09","2026-10-24:12","2026-10-24:15","2026-10-24:18","2026-10-24:21"]);
    expect(garminScheduleSlot(new Date("2026-10-24T02:59:59.999Z"))).toBe("2026-10-24:00");
    expect(garminScheduleSlot(new Date("2026-10-24T03:00:00Z"))).toBe("2026-10-24:03");
    expect(garminScheduleSlot(new Date("2026-10-25T00:00:00Z"))).toBe("2026-10-25:00");
  });
  it("does not duplicate Garmin slots during a repeated local clock hour and includes yesterday after midnight", () => {
    // Europe/Oslo clocks repeat 02:00; cadence remains tied to elapsed UTC hours.
    expect(garminScheduleSlot(new Date("2026-10-25T02:30:00+02:00"))).toBe(garminScheduleSlot(new Date("2026-10-25T02:30:00+01:00")));
    expect(garminWindow("2026-10-25",true)).toEqual({from:"2026-10-19",through:"2026-10-25"});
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
