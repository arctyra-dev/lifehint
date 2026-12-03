import { describe, expect, it } from "vitest";
import { weatherTemporalCoverage } from "../src/worker/weather-windows";

const startAt = "2026-10-20T00:15:00Z";
const at = (minutes: number) => new Date(Date.parse(startAt) + minutes * 60_000).toISOString();
const point = (minutes: number, coverage = 1) => ({ observedAt: at(minutes), coverage });
const window = (minutes: number) => ({ startAt, endAt: at(minutes) });

describe("weather temporal coverage", () => {
  it("counts a dense burst in one hourly slot as one of six hours", () => {
    const burst = Array.from({ length: 60 }, (_, minute) => point(minute));
    expect(weatherTemporalCoverage(burst, window(360))).toBeCloseTo(1 / 6);
  });

  it("deduplicates station readings in the same slot and excludes empty or outside observations", () => {
    const readings = [point(0), point(0), point(20), point(59), point(60, 0), point(-1), point(360), { observedAt: "invalid", coverage: 1 }];
    expect(weatherTemporalCoverage(readings, window(360))).toBeCloseTo(1 / 6);
  });

  it("reports full coverage when every hourly slot has a valid observation", () => {
    expect(weatherTemporalCoverage([0, 60, 120, 180, 240, 300].map(minutes => point(minutes)), window(360))).toBe(1);
  });

  it("weights the final partial slot by its actual half-hour duration", () => {
    expect(weatherTemporalCoverage([point(360)], window(390))).toBeCloseTo(0.5 / 6.5);
    expect(weatherTemporalCoverage([0, 60, 120, 180, 240, 300, 360].map(minutes => point(minutes)), window(390))).toBe(1);
    expect(weatherTemporalCoverage([point(0)], window(30))).toBe(1);
  });

  it("returns zero for empty readings or invalid and empty bounds", () => {
    expect(weatherTemporalCoverage([], window(360))).toBe(0);
    expect(weatherTemporalCoverage([point(0)], window(0))).toBe(0);
    expect(weatherTemporalCoverage([point(0)], window(-60))).toBe(0);
    expect(weatherTemporalCoverage([point(0)], { startAt: "invalid", endAt: at(360) })).toBe(0);
  });
});
