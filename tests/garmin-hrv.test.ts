import { describe, expect, it } from "vitest";
import type { Metric } from "../src/contracts";
import { garminHrvContext } from "../src/domain/garmin-hrv";

const date = "2026-11-01";
const reading: Metric = { code: "hrv_7day", label: "Syntetisk HRV", value: 35, unit: "ms", date, source: { provider: "garmin" } };
const summary = { calendarDate: date, weeklyAvg: 35, status: "UNBALANCED", baseline: { balancedLow: 20, balancedUpper: 34 } };

describe("Garmin HRV context", () => {
  it("uses Garmin's unbalanced classification even when the reading is above the normal range", () => {
    expect(garminHrvContext(summary, reading)).toEqual({ status: "UNBALANCED", baseline: { lower: 20, upper: 34 } });
  });
  it("retains Garmin's status independently of absent or inapplicable bounds", () => {
    expect(garminHrvContext({ ...summary, status: "POOR" }, reading)).toEqual({ status: "POOR", baseline: null });
    expect(garminHrvContext({ ...summary, baseline: { balancedLow: 46, balancedUpper: 34 } }, reading)).toEqual({ status: "UNBALANCED", baseline: null });
    expect(garminHrvContext({ ...summary, status: "NONE", baseline: null }, reading)).toBeNull();
  });
  it("rejects another source, date or value", () => {
    expect(garminHrvContext(summary, { ...reading, source: { provider: "sheet" } })).toBeNull();
    expect(garminHrvContext({ ...summary, calendarDate: "2026-10-30" }, reading)).toBeNull();
    expect(garminHrvContext(summary, { ...reading, value: 30 })).toBeNull();
    expect(garminHrvContext(summary, { ...reading, code: "hrv_overnight" })).toBeNull();
  });
});
