import { expect, it } from "vitest";
import { metricDisplay, qualityLabel } from "../src/lib/metric-display";
import type { Metric } from "../src/contracts";
const metric = (code: string, value: number | null, unit: string): Metric => ({ code, value, unit, label: code, date: "2026-10-24", source: { provider: "demo" } });
it("formats seconds and decimal-hour sleep as hours and minutes without conflating HRV", () => {
  expect(metricDisplay(metric("sleep_duration", 30600, "s"))).toEqual({ value: "8 t 30 min", unit: "" });
  expect(metricDisplay(metric("sleep_duration_hours", 8.5, "h"))).toEqual({ value: "8 t 30 min", unit: "" });
  expect(metricDisplay(metric("overnight_hrv", 42, "ms"))).toEqual({ value: "42", unit: "ms" });
  expect(metricDisplay(metric("sleep_duration", null, "s")).value).toBe("Mangler");
});
it("uses Norwegian source quality and kilograms", () => {
  expect(qualityLabel("observed")).toBe("Målt");
  expect(qualityLabel("missing_or_invalid")).toBe("Måling mangler eller kan ikke brukes");
  expect(metricDisplay(metric("weight", 70.5, "kilograms"))).toEqual({ value: "70,5", unit: "kg" });
});
