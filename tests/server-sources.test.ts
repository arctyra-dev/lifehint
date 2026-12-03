import { describe,it,expect } from "vitest";
import { selectCanonicalMetrics,selectCanonicalSleep,selectCanonicalActivities } from "../src/server/source-selection";
import type { Metric } from "../src/contracts";

const metric=(provider:Metric["source"]["provider"],value:number|null,code="hrv_overnight",unit="ms",knownAt="2026-10-01T10:00:00Z")=>({code,unit,value,source:{provider,knownAt}});
describe("canonical observation selection",()=>{
  it("prefers explicit values and source priority regardless of late imports",()=>{
    const selected=selectCanonicalMetrics([metric("sheet",70,"hrv_overnight","ms","2026-10-20T10:00:00Z"),metric("garmin",55),metric("manual",61)]);
    expect(selected.map(m=>m.value)).toEqual([61]);
    expect(selectCanonicalMetrics([metric("manual",null),metric("garmin",0)])[0].value).toBe(0);
  });
  it("never merges different semantics or units and chooses newest revision within a source",()=>{
    const selected=selectCanonicalMetrics([metric("sheet",60),metric("sheet",72,"hrv_rolling_unconfirmed"),metric("sheet",7,"sleep_duration","hours"),metric("sheet",25000,"sleep_duration","s"),metric("sheet",64,"hrv_overnight","ms","2026-10-21T10:00:00Z")]);
    expect(selected).toHaveLength(4);expect(selected.find(m=>m.code==="hrv_overnight")?.value).toBe(64);
  });
  it("uses source priority for nights and only removes explicitly confirmed activity duplicates",()=>{
    const garmin={source:{provider:"garmin" as const},duplicateGroup:"confirmed-1"};const sheet={source:{provider:"sheet" as const},duplicateGroup:"confirmed-1"};
    expect(selectCanonicalSleep([sheet,garmin])).toBe(garmin);
    expect(selectCanonicalActivities([sheet,garmin,{source:{provider:"prototype" as const}}])).toHaveLength(2);
    expect(selectCanonicalActivities([{source:{provider:"sheet" as const}},{source:{provider:"garmin" as const}}])).toHaveLength(2);
  });
});
