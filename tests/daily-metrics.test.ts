import { describe, expect, it } from "vitest";
import type { Metric } from "../src/contracts";
import { dailyMetricReadings } from "../src/domain/daily-metrics";

const metric = (code: string, value: number | null, provider: Metric["source"]["provider"] = "garmin"): Metric => ({ code, label: code, value, unit: "ms", date: "2026-10-20", source: { provider } });
describe("daily summary metric semantics", () => {
  it("uses explicit overnight HRV without substituting a rolling sheet average", () => {
    const readings = dailyMetricReadings([metric("hrv", 99, "sheet"), metric("hrv_7day", 80), metric("hrv_overnight", 42)]);
    expect(readings[0]).toMatchObject({ key: "nightHrv", label: "HRV gjennom natten", metric: { code: "hrv_overnight", value: 42 } });
    expect(dailyMetricReadings([metric("hrv", 99, "sheet")])[0].metric).toBeUndefined();
  });
  it("preserves zero and labels the exact Body Battery timing instead of merging meanings", () => {
    const readings = dailyMetricReadings([metric("resting_hr", 0), metric("body_battery_current", 0)]);
    expect(readings[1].metric?.value).toBe(0);
    expect(readings[2]).toMatchObject({ label: "Siste Body Battery", metric: { value: 0 } });
    expect(dailyMetricReadings([metric("sheet_body_battery", 45, "sheet")])[2]).toMatchObject({ label: "Body Battery · tidspunkt ukjent", metric: { source: { provider: "sheet" } } });
  });
  it("prefers available morning measurements and never replaces missing values with zero", () => {
    const readings = dailyMetricReadings([metric("body_battery_current", 30), metric("body_battery_morning", 75)]);
    expect(readings[2]).toMatchObject({ label: "Body Battery ved oppvåkning", metric: { value: 75 } });
    expect(dailyMetricReadings([metric("resting_hr", null)])[1].metric?.value).toBeNull();
    expect(dailyMetricReadings([metric("body_battery_charged", 90)])[2].metric).toBeUndefined();
  });
});
